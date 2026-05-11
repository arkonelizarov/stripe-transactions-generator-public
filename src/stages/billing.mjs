import {
  attempt,
  createCustomer,
  createSummary,
  metadata,
  scopedAmount,
  scopedCardPaymentMethod,
  scopedDiscountName,
  scopedFeatureLookupKey,
  scopedFeatureName,
  scopedMarketingFeatures,
  scopedProductDescription,
  scopedProductImageAsset,
  scopedProductName,
  scopedServiceNote,
  scopedShippingName,
  scopedTaxRateParams,
  uniqueCouponTerms
} from './shared.mjs';

export const stageName = 'billing';

async function updateInvoicePaymentDescription(stripe, summary, label, invoiceId, description, metadataValues) {
  const invoice = await stripe.invoices.retrieve(invoiceId, {
    expand: ['payment_intent']
  });
  const paymentIntentId = typeof invoice.payment_intent === 'string'
    ? invoice.payment_intent
    : invoice.payment_intent?.id;

  if (!paymentIntentId) {
    return null;
  }

  return attempt(summary, label, () => stripe.paymentIntents.update(paymentIntentId, {
    description,
    metadata: metadataValues
  }));
}

async function attachEntitlementFeatures(stripe, summary, product, context, category, sequence) {
  const attached = [];

  for (let offset = 0; offset < 3; offset += 1) {
    const feature = await attempt(summary, `entitlement_feature.${sequence}.${offset + 1}`, () => stripe.entitlements.features.create({
      name: scopedFeatureName(context, category, sequence, offset),
      lookup_key: scopedFeatureLookupKey(context, category, sequence, offset),
      metadata: metadata(context, `${category}_entitlement_features`, sequence, {
        product_id: product.id,
        feature_offset: String(offset)
      })
    }));

    if (!feature) {
      continue;
    }

    const productFeature = await attempt(summary, `product_feature.${sequence}.${offset + 1}`, () => stripe.products.createFeature(product.id, {
      entitlement_feature: feature.id
    }));

    if (productFeature) {
      attached.push(feature.id);
    }
  }

  return attached;
}

export async function run(stripe, baseContext) {
  const context = { ...baseContext, stage: stageName };
  const summary = createSummary(stageName);

  for (let index = 0; index < context.count; index += 1) {
    const sequence = index + 1;
    console.log(`  round ${sequence}/${context.count}`);

    const product = await attempt(summary, `product.${sequence}`, async () => {
      const name = scopedProductName(context, 'products', sequence, 'Plus');
      const image = await scopedProductImageAsset(stripe, context, 'products', sequence, 'Plus');
      return stripe.products.create({
        name,
        description: scopedProductDescription(context, 'products', sequence, 'subscription billing and invoice testing'),
        images: [image.url],
        marketing_features: scopedMarketingFeatures(context, 'product_marketing_features', sequence),
        metadata: metadata(context, 'products', sequence, {
          image_validated: 'true',
          image_unique: 'true',
          image_hosted_by: 'stripe_files',
          image_file_id: image.fileId,
          image_file_link_id: image.fileLinkId,
          image_source_final_url: image.sourceFinalUrl
        })
      });
    });

    if (product) {
      await attachEntitlementFeatures(stripe, summary, product, context, 'product_features', sequence);
    }

    const taxRate = await attempt(summary, `tax_rate.${sequence}`, () => stripe.taxRates.create({
      ...scopedTaxRateParams(context, 'tax_rates', sequence),
      metadata: metadata(context, 'tax_rates', sequence)
    }));

    const oneTimePrice = product && await attempt(summary, `price.one_time.${sequence}`, () => stripe.prices.create({
      product: product.id,
      unit_amount: scopedAmount(context, 'one_time_prices', sequence, 1900, 12000),
      currency: context.currency,
      metadata: metadata(context, 'one_time_prices', sequence)
    }));

    const recurringInterval = sequence % 2 === 0 ? 'year' : 'month';
    const recurringPrice = product && await attempt(summary, `price.recurring.${sequence}`, () => stripe.prices.create({
      product: product.id,
      unit_amount: scopedAmount(context, 'recurring_prices', sequence, 2900, 12000),
      currency: context.currency,
      recurring: {
        interval: recurringInterval
      },
      metadata: metadata(context, 'recurring_prices', sequence)
    }));

    const addOnPrice = product && await attempt(summary, `price.add_on.${sequence}`, () => stripe.prices.create({
      product: product.id,
      unit_amount: scopedAmount(context, 'add_on_prices', sequence, 700, 7000),
      currency: context.currency,
      recurring: {
        interval: recurringInterval
      },
      nickname: `${scopedProductName(context, 'add_on_prices', sequence, 'Add-On')} seat pack`,
      metadata: metadata(context, 'add_on_prices', sequence)
    }));

    const coupon = await attempt(summary, `coupon.${sequence}`, async () => stripe.coupons.create({
      ...await uniqueCouponTerms(stripe, context, 'coupons', sequence),
      name: scopedDiscountName(context, 'coupons', sequence),
      metadata: metadata(context, 'coupons', sequence, {
        terms_varied: 'true'
      })
    }));

    if (coupon) {
      await attempt(summary, `promotion_code.${sequence}`, () => stripe.promotionCodes.create({
        coupon: coupon.id,
        code: `SANDBOX-${context.runId}-${sequence}`.toUpperCase(),
        metadata: metadata(context, 'promotion_codes', sequence)
      }));
    }

    const testClock = await attempt(summary, `test_clock.${sequence}`, () => stripe.testHelpers.testClocks.create({
      frozen_time: Math.floor(Date.now() / 1000),
      name: `${scopedProductName(context, 'renewal_clocks', sequence)} Renewal Clock`
    }));

    const customer = await attempt(summary, `customer.subscription.${sequence}`, () => createCustomer(stripe, context, 'subscription_customers', sequence, {
      ...(testClock ? { test_clock: testClock.id } : {}),
      payment_method: scopedCardPaymentMethod(context, 'subscription_customer_payment_methods', sequence),
      invoice_settings: {
        default_payment_method: scopedCardPaymentMethod(context, 'subscription_customer_payment_methods', sequence)
      }
    }));

    if (customer && recurringPrice) {
      const subscription = await attempt(summary, `subscription.${sequence}`, () => stripe.subscriptions.create({
        customer: customer.id,
        items: [{ price: recurringPrice.id }],
        ...(coupon ? { coupon: coupon.id } : {}),
        ...(taxRate ? { default_tax_rates: [taxRate.id] } : {}),
        payment_behavior: 'allow_incomplete',
        description: scopedServiceNote(context, 'subscriptions', sequence),
        expand: ['latest_invoice.payment_intent'],
        metadata: metadata(context, 'subscriptions', sequence)
      }));

      const latestInvoiceId = typeof subscription?.latest_invoice === 'string'
        ? subscription.latest_invoice
        : subscription?.latest_invoice?.id;

      if (latestInvoiceId) {
        await updateInvoicePaymentDescription(
          stripe,
          summary,
          `subscription.payment_description.${sequence}`,
          latestInvoiceId,
          `${scopedProductName(context, 'subscriptions', sequence)} membership launch for ${scopedDiscountName(context, 'subscriptions', sequence)}`,
          metadata(context, 'subscription_payment_descriptions', sequence)
        );
      }

      if (subscription && addOnPrice) {
        await attempt(summary, `subscription_item.add_on.${sequence}`, () => stripe.subscriptionItems.create({
          subscription: subscription.id,
          price: addOnPrice.id,
          quantity: 2 + (sequence % 3),
          proration_behavior: 'none',
          metadata: metadata(context, 'subscription_items', sequence)
        }));
      }

      await attempt(summary, `customer_balance_transaction.${sequence}`, () => stripe.customers.createBalanceTransaction(customer.id, {
        amount: -1 * scopedAmount(context, 'customer_balance_transactions', sequence, 400, 4000),
        currency: context.currency,
        description: `${scopedDiscountName(context, 'customer_balance_transactions', sequence)} account credit for ${scopedProductName(context, 'customer_balance_transactions', sequence)}`,
        metadata: metadata(context, 'customer_balance_transactions', sequence)
      }));

      const cashBalanceCustomer = await attempt(summary, `customer.cash_balance.${sequence}`, () => createCustomer(stripe, context, 'cash_balance_customers', sequence, {
        cash_balance: {
          settings: {
            reconciliation_mode: 'manual'
          }
        }
      }));

      if (cashBalanceCustomer) {
        await attempt(summary, `customer.cash_balance_funding.${sequence}`, () => stripe.testHelpers.customers.fundCashBalance(cashBalanceCustomer.id, {
          amount: scopedAmount(context, 'cash_balance_fundings', sequence, 1800, 12000),
          currency: context.currency,
          reference: scopedServiceNote(context, 'cash_balance_bank_transfers', sequence)
        }));
      }
    }

    if (recurringPrice) {
      const trialClock = await attempt(summary, `test_clock.trial.${sequence}`, () => stripe.testHelpers.testClocks.create({
        frozen_time: Math.floor(Date.now() / 1000),
        name: `${scopedProductName(context, 'trial_clocks', sequence, 'Trial')} clock`
      }));

      const trialCustomer = trialClock && await attempt(summary, `customer.trial_clock.${sequence}`, () => createCustomer(stripe, context, 'trial_clock_customers', sequence, {
        test_clock: trialClock.id,
        payment_method: scopedCardPaymentMethod(context, 'trial_customer_payment_methods', sequence),
        invoice_settings: {
          default_payment_method: scopedCardPaymentMethod(context, 'trial_customer_payment_methods', sequence)
        }
      }));

      if (trialClock && trialCustomer) {
        await attempt(summary, `subscription.trial_clock.${sequence}`, () => stripe.subscriptions.create({
          customer: trialCustomer.id,
          items: [{ price: recurringPrice.id, quantity: 2 }],
          trial_period_days: 3,
          payment_behavior: 'allow_incomplete',
          description: scopedServiceNote(context, 'trial_subscriptions', sequence),
          metadata: metadata(context, 'trial_subscriptions', sequence)
        }));

        await attempt(summary, `test_clock.advance_trial.${sequence}`, () => stripe.testHelpers.testClocks.advance(trialClock.id, {
          frozen_time: Math.floor(Date.now() / 1000) + 4 * 24 * 60 * 60
        }));
      }

      const failedClock = await attempt(summary, `test_clock.failed_renewal.${sequence}`, () => stripe.testHelpers.testClocks.create({
        frozen_time: Math.floor(Date.now() / 1000),
        name: `${scopedProductName(context, 'failed_renewal_clocks', sequence, 'Failed Renewal')} clock`
      }));

      const failedCustomer = failedClock && await attempt(summary, `customer.failed_renewal.${sequence}`, () => createCustomer(stripe, context, 'failed_renewal_customers', sequence, {
        test_clock: failedClock.id,
        skipDefaultPaymentMethod: true
      }));

      if (failedClock && failedCustomer) {
        await attempt(summary, `subscription.failed_renewal.${sequence}`, () => stripe.subscriptions.create({
          customer: failedCustomer.id,
          items: [{ price: recurringPrice.id, quantity: 3 }],
          trial_period_days: 3,
          payment_behavior: 'allow_incomplete',
          description: scopedServiceNote(context, 'failed_renewal_subscriptions', sequence),
          metadata: metadata(context, 'failed_renewal_subscriptions', sequence)
        }));

        await attempt(summary, `test_clock.advance_failed_renewal.${sequence}`, () => stripe.testHelpers.testClocks.advance(failedClock.id, {
          frozen_time: Math.floor(Date.now() / 1000) + 32 * 24 * 60 * 60
        }));
      }
    }

    const invoiceCustomer = await attempt(summary, `customer.invoice.${sequence}`, () => createCustomer(stripe, context, 'invoice_customers', sequence, {
      payment_method: scopedCardPaymentMethod(context, 'invoice_customer_payment_methods', sequence),
      invoice_settings: {
        default_payment_method: scopedCardPaymentMethod(context, 'invoice_customer_payment_methods', sequence)
      }
    }));

    if (invoiceCustomer && oneTimePrice) {
      await attempt(summary, `invoice_item.${sequence}`, () => stripe.invoiceItems.create({
        customer: invoiceCustomer.id,
        price: oneTimePrice.id,
        ...(taxRate ? { tax_rates: [taxRate.id] } : {}),
        description: `${scopedProductName(context, 'invoice_items', sequence)} one-time invoice line for ${scopedDiscountName(context, 'invoice_items', sequence)}`,
        metadata: metadata(context, 'invoice_items', sequence)
      }));

      const invoice = await attempt(summary, `invoice.${sequence}`, async () => {
        const created = await stripe.invoices.create({
          customer: invoiceCustomer.id,
          collection_method: 'charge_automatically',
          auto_advance: false,
          pending_invoice_items_behavior: 'include',
          ...(taxRate ? { default_tax_rates: [taxRate.id] } : {}),
          description: `${scopedProductName(context, 'invoices', sequence)} invoice for ${scopedServiceNote(context, 'invoices', sequence)}`,
          metadata: metadata(context, 'invoices', sequence)
        });
        return stripe.invoices.finalizeInvoice(created.id);
      });

      let paidInvoice = null;
      if (invoice?.status === 'paid' || invoice?.amount_remaining === 0) {
        paidInvoice = invoice;
        summary.created.push({ label: `invoice.paid.${sequence}`, id: invoice.id });
        console.log(`  ok invoice.paid.${sequence}: ${invoice.id}`);
      } else if (invoice) {
        paidInvoice = await attempt(summary, `invoice.pay.${sequence}`, () => stripe.invoices.pay(invoice.id));
      }

      if (paidInvoice) {
        await updateInvoicePaymentDescription(
          stripe,
          summary,
          `invoice.payment_description.${sequence}`,
          paidInvoice.id,
          `${scopedProductName(context, 'invoice_payments', sequence)} invoice checkout for ${scopedServiceNote(context, 'invoice_payments', sequence)}`,
          metadata(context, 'invoice_payment_descriptions', sequence)
        );
      }

      const creditAmount = Math.min(500, paidInvoice?.amount_paid || paidInvoice?.total || paidInvoice?.amount_due || 0);
      if (paidInvoice && creditAmount > 0) {
        await attempt(summary, `credit_note.${sequence}`, () => stripe.creditNotes.create({
          invoice: paidInvoice.id,
          refund_amount: creditAmount,
          lines: [
            {
              type: 'custom_line_item',
              description: `${scopedDiscountName(context, 'credit_notes', sequence)} service credit`,
              quantity: 1,
              unit_amount: creditAmount
            }
          ],
          metadata: metadata(context, 'credit_notes', sequence)
        }));
      }
    }

    await attempt(summary, `shipping_rate.${sequence}`, () => stripe.shippingRates.create({
      display_name: scopedShippingName(context, 'shipping_rates', sequence),
      type: 'fixed_amount',
      fixed_amount: {
        amount: scopedAmount(context, 'shipping_rates', sequence, 500, 3000),
        currency: context.currency
      },
      metadata: metadata(context, 'shipping_rates', sequence)
    }));
  }

  return summary;
}

import {
  attempt,
  createCustomer,
  createSummary,
  metadata,
  scopedAmount,
  scopedMarketingFeatures,
  scopedProductDescription,
  scopedProductImageAsset,
  scopedProductName
} from './shared.mjs';

export const stageName = 'checkout';

export async function run(stripe, baseContext) {
  const context = { ...baseContext, stage: stageName };
  const summary = createSummary(stageName);

  for (let index = 0; index < context.count; index += 1) {
    const sequence = index + 1;
    console.log(`  round ${sequence}/${context.count}`);

    const product = await attempt(summary, `product.${sequence}`, async () => {
      const name = scopedProductName(context, 'products', sequence, 'Checkout Bundle');
      const image = await scopedProductImageAsset(stripe, context, 'products', sequence, 'Checkout Bundle');
      return stripe.products.create({
        name,
        description: scopedProductDescription(context, 'products', sequence, 'hosted checkout and payment link testing'),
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

    const price = product && await attempt(summary, `price.${sequence}`, () => stripe.prices.create({
      product: product.id,
      unit_amount: scopedAmount(context, 'prices', sequence, 3300, 12000),
      currency: context.currency,
      metadata: metadata(context, 'prices', sequence)
    }));

    const customer = await attempt(summary, `customer.${sequence}`, () => createCustomer(stripe, context, 'customers', sequence));

    if (price && customer) {
      await attempt(summary, `checkout_session.payment.${sequence}`, () => stripe.checkout.sessions.create({
        mode: 'payment',
        customer: customer.id,
        line_items: [{ price: price.id, quantity: 1 }],
        success_url: 'https://example.com/success?session_id={CHECKOUT_SESSION_ID}',
        cancel_url: 'https://example.com/cancel',
        metadata: metadata(context, 'checkout_payment_sessions', sequence)
      }));

      await attempt(summary, `payment_link.${sequence}`, () => stripe.paymentLinks.create({
        line_items: [{ price: price.id, quantity: 1 }],
        metadata: metadata(context, 'payment_links', sequence)
      }));
    }

    const recurringPrice = product && await attempt(summary, `price.recurring.${sequence}`, () => stripe.prices.create({
      product: product.id,
      unit_amount: scopedAmount(context, 'recurring_prices', sequence, 2200, 12000),
      currency: context.currency,
      recurring: {
        interval: 'month'
      },
      metadata: metadata(context, 'recurring_prices', sequence)
    }));

    if (recurringPrice && customer) {
      await attempt(summary, `checkout_session.subscription.${sequence}`, () => stripe.checkout.sessions.create({
        mode: 'subscription',
        customer: customer.id,
        line_items: [{ price: recurringPrice.id, quantity: 1 }],
        success_url: 'https://example.com/subscription/success?session_id={CHECKOUT_SESSION_ID}',
        cancel_url: 'https://example.com/subscription/cancel',
        metadata: metadata(context, 'checkout_subscription_sessions', sequence)
      }));
    }

    if (customer) {
      await attempt(summary, `billing_portal_session.${sequence}`, () => stripe.billingPortal.sessions.create({
        customer: customer.id,
        return_url: 'https://example.com/account'
      }));
    }
  }

  return summary;
}

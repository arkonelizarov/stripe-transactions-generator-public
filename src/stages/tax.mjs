import {
  attempt,
  createCustomer,
  createSummary,
  idempotencyKey,
  metadata,
  scopedAmount,
  scopedProductName,
  scopedServiceNote,
  scopedShippingName
} from './shared.mjs';

export const stageName = 'tax';

function address(sequence) {
  return {
    line1: `${100 + sequence} Market Street`,
    city: 'San Francisco',
    state: 'CA',
    postal_code: '94103',
    country: 'US'
  };
}

export async function run(stripe, baseContext) {
  const context = { ...baseContext, stage: stageName };
  const summary = createSummary(stageName);

  for (let index = 0; index < context.count; index += 1) {
    const sequence = index + 1;
    console.log(`  round ${sequence}/${context.count}`);

    await attempt(summary, `tax_settings.retrieve.${sequence}`, () => stripe.tax.settings.retrieve());

    await attempt(summary, `tax_registration.us_ca.${sequence}`, () => stripe.tax.registrations.create({
      country: 'US',
      active_from: 'now',
      country_options: {
        us: {
          state: 'CA',
          type: 'state_sales_tax'
        }
      }
    }));

    const customer = await attempt(summary, `customer.tax.${sequence}`, () => createCustomer(stripe, context, 'tax_customers', sequence, {
      address: address(sequence),
      shipping: {
        name: scopedServiceNote(context, 'tax_shipment_recipients', sequence),
        address: address(sequence)
      },
      tax: {
        validate_location: 'immediately'
      }
    }));

    const calculation = await attempt(summary, `tax_calculation.${sequence}`, () => stripe.tax.calculations.create({
      currency: context.currency,
      customer: customer?.id,
      customer_details: customer ? undefined : {
        address: address(sequence),
        address_source: 'shipping'
      },
      line_items: [
        {
          amount: scopedAmount(context, 'tax_line_items_goods', sequence, 2400, 12000),
          reference: `line-${context.runId}-${sequence}-coffee`,
          tax_behavior: 'exclusive',
          tax_code: 'txcd_99999999',
          quantity: 1
        },
        {
          amount: scopedAmount(context, 'tax_line_items_services', sequence, 900, 7000),
          reference: `line-${context.runId}-${sequence}-service`,
          tax_behavior: 'exclusive',
          tax_code: 'txcd_10000000',
          quantity: 2
        }
      ],
      shipping_cost: {
        amount: scopedAmount(context, 'tax_shipping_costs', sequence, 500, 3000),
        tax_behavior: 'exclusive',
        tax_code: 'txcd_92010001'
      },
      expand: ['line_items']
    }));

    if (calculation) {
      await attempt(summary, `tax_calculation.line_items.${sequence}`, () => stripe.tax.calculations.listLineItems(calculation.id, {
        limit: 5
      }));

      const transaction = await attempt(summary, `tax_transaction.${sequence}`, () => stripe.tax.transactions.createFromCalculation({
        calculation: calculation.id,
        reference: `order-${context.runId}-${sequence}-${scopedProductName(context, 'tax_transactions', sequence).toLowerCase().replaceAll(' ', '-')}`,
        metadata: metadata(context, 'tax_transactions', sequence, {
          order_note: `${scopedShippingName(context, 'tax_transactions', sequence)} for ${scopedProductName(context, 'tax_transactions', sequence)}`
        })
      }, {
        idempotencyKey: idempotencyKey(context, 'tax_transactions', sequence)
      }));

      if (transaction) {
        await attempt(summary, `tax_transaction_reversal.${sequence}`, () => stripe.tax.transactions.createReversal({
          mode: 'full',
          original_transaction: transaction.id,
          reference: `refund-${context.runId}-${sequence}`,
          metadata: metadata(context, 'tax_transaction_reversals', sequence)
        }, {
          idempotencyKey: idempotencyKey(context, 'tax_transaction_reversals', sequence)
        }));
      }
    }
  }

  return summary;
}

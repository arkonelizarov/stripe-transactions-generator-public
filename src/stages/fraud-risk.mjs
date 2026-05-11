import {
  attempt,
  createConfirmedPayment,
  createSummary,
  idempotencyKey,
  metadata,
  scopedCustomerName,
  scopedServiceNote
} from './shared.mjs';

export const stageName = 'fraud-risk';

export async function run(stripe, baseContext) {
  const context = { ...baseContext, stage: stageName };
  const summary = createSummary(stageName);

  for (let index = 0; index < context.count; index += 1) {
    const sequence = index + 1;
    console.log(`  round ${sequence}/${context.count}`);

    const valueList = await attempt(summary, `value_list.email.${sequence}`, () => stripe.radar.valueLists.create({
      alias: `sandbox_email_watch_${context.runId}_${sequence}`.toLowerCase(),
      name: `${scopedServiceNote(context, 'friendly_fraud_watchlists', sequence)}`,
      item_type: 'email',
      metadata: metadata(context, 'value_lists', sequence)
    }));

    if (valueList) {
      await attempt(summary, `value_list_item.email.${sequence}`, () => stripe.radar.valueListItems.create({
        value_list: valueList.id,
        value: `${scopedCustomerName(context, 'value_list_items', sequence).toLowerCase().replaceAll(' ', '.')}+risk@example.com`
      }));
    }

    await attempt(summary, `payment.dispute_trigger.${sequence}`, async () => {
      const row = await createConfirmedPayment(stripe, context, 'dispute_trigger_payments', sequence, {
        paymentMethod: 'pm_card_createDispute',
        paymentAmount: 4200 + sequence * 111
      });
      return row.paymentIntent;
    });

    await attempt(summary, `disputes.list.${sequence}`, async () => {
      const disputes = await stripe.disputes.list({ limit: 3 });
      return {
        id: disputes.data[0]?.id ?? 'no_disputes_available_yet',
        object: 'dispute.list'
      };
    });

    await attempt(summary, `reviews.list.${sequence}`, async () => {
      const reviews = await stripe.reviews.list({ limit: 3 });
      return {
        id: reviews.data[0]?.id ?? 'no_reviews_available_yet',
        object: 'review.list'
      };
    });

    await attempt(summary, `early_fraud_warnings.list.${sequence}`, async () => {
      const warnings = await stripe.radar.earlyFraudWarnings.list({ limit: 3 });
      return {
        id: warnings.data[0]?.id ?? 'no_early_fraud_warnings_available_yet',
        object: 'early_fraud_warning.list'
      };
    });
  }

  return summary;
}

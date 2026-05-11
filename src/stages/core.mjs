import {
  amount,
  attempt,
  createConfirmedPayment,
  createSummary,
  idempotencyKey,
  metadata,
  scopedAmount,
  scopedCompanyName
} from './shared.mjs';

export const stageName = 'core';

export async function run(stripe, baseContext) {
  const context = { ...baseContext, stage: stageName };
  const summary = createSummary(stageName);

  for (let index = 0; index < context.count; index += 1) {
    const sequence = index + 1;
    console.log(`  round ${sequence}/${context.count}`);

    const succeeded = await attempt(summary, `payment.succeeded.${sequence}`, async () => {
      const row = await createConfirmedPayment(stripe, context, 'payments', sequence, {
        paymentAmount: scopedAmount(context, 'payments', sequence, 1100)
      });
      return row.paymentIntent;
    });

    await attempt(summary, `payment.failed.${sequence}`, async () => {
      const row = await createConfirmedPayment(stripe, context, 'failed_payments', sequence, {
        paymentMethod: 'pm_card_chargeDeclined',
        paymentAmount: scopedAmount(context, 'failed_payments', sequence, 1300),
        allowPaymentError: true
      });
      return row.paymentIntent;
    });

    await attempt(summary, `payment.requires_capture.${sequence}`, async () => {
      const row = await createConfirmedPayment(stripe, context, 'manual_capture_payments', sequence, {
        captureMethod: 'manual',
        paymentAmount: scopedAmount(context, 'manual_capture_payments', sequence, 1500)
      });
      return row.paymentIntent;
    });

    if (succeeded) {
      const refundAmount = scopedAmount(context, 'refunds', sequence, 100, Math.max(200, succeeded.amount - 100));

      await attempt(summary, `refund.${sequence}`, () => stripe.refunds.create(
        {
          payment_intent: succeeded.id,
          amount: Math.min(succeeded.amount, refundAmount),
          reason: sequence % 2 === 0 ? 'requested_by_customer' : 'duplicate',
          metadata: metadata(context, 'refunds', sequence, {
            original_payment_intent: succeeded.id
          })
        },
        {
          idempotencyKey: idempotencyKey(context, 'refunds', sequence)
        }
      ));
    }

    await attempt(summary, `topup.${sequence}`, () => stripe.topups.create(
      {
        amount: scopedAmount(context, 'topups', sequence, 1800, 12000),
        currency: context.currency,
        ...(context.topupSource ? { source: context.topupSource } : {}),
        description: `${scopedCompanyName(context, 'topups', sequence)} balance top-up`,
        statement_descriptor: 'TEST TOPUP',
        metadata: metadata(context, 'topups', sequence)
      },
      {
        idempotencyKey: idempotencyKey(context, 'topups', sequence)
      }
    ));

    await attempt(summary, `payout.${sequence}`, () => stripe.payouts.create(
      {
        amount: scopedAmount(context, 'payouts', sequence, 25000, 50000),
        currency: context.currency,
        destination: context.payoutDestination,
        description: `${scopedCompanyName(context, 'payouts', sequence)} supplier payout`,
        metadata: metadata(context, 'payouts', sequence)
      },
      {
        idempotencyKey: idempotencyKey(context, 'payouts', sequence)
      }
    ));

    await attempt(summary, `dispute_source_payment.${sequence}`, async () => {
      const row = await createConfirmedPayment(stripe, context, 'dispute_source_payments', sequence, {
        paymentMethod: 'pm_card_createDispute',
        paymentAmount: scopedAmount(context, 'dispute_source_payments', sequence, 2500)
      });
      return row.paymentIntent;
    });
  }

  return summary;
}

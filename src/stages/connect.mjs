import {
  attempt,
  createConfirmedPayment,
  createSummary,
  metadata,
  scopedAmount,
  scopedCompanyName,
  scopedCustomerName,
  scopedServiceNote
} from './shared.mjs';

export const stageName = 'connect';

export async function run(stripe, baseContext) {
  const context = { ...baseContext, stage: stageName };
  const summary = createSummary(stageName);

  for (let index = 0; index < context.count; index += 1) {
    const sequence = index + 1;
    console.log(`  round ${sequence}/${context.count}`);

    const connectedAccount = await attempt(summary, `connected_account.${sequence}`, () => stripe.accounts.create({
      type: 'custom',
      country: 'US',
      email: `connect-${context.runId}-${sequence}@example.com`,
      business_type: 'individual',
      business_profile: {
        name: scopedCompanyName(context, 'connected_accounts', sequence),
        product_description: `${scopedCompanyName(context, 'connected_account_profiles', sequence)} marketplace seller profile`,
        mcc: '5734',
        url: `https://moonwell-market.com/sellers/${sequence}`
      },
      individual: {
        first_name: scopedCustomerName(context, 'connected_account_people', sequence).split(' ')[0],
        last_name: scopedCustomerName(context, 'connected_account_people', sequence).split(' ').slice(1).join(' '),
        email: `seller-${context.runId}-${sequence}@example.com`,
        phone: '+18005550199',
        dob: {
          day: 1,
          month: 1,
          year: 1990
        },
        address: {
          line1: '354 Oyster Point Blvd',
          city: 'South San Francisco',
          state: 'CA',
          postal_code: '94080',
          country: 'US'
        },
        ssn_last_4: '0000'
      },
      capabilities: {
        card_payments: { requested: true },
        transfers: { requested: true }
      },
      tos_acceptance: {
        date: Math.floor(Date.now() / 1000),
        ip: '127.0.0.1'
      },
      metadata: metadata(context, 'connected_accounts', sequence)
    }));

    if (connectedAccount) {
      await attempt(summary, `account_link.${sequence}`, () => stripe.accountLinks.create({
        account: connectedAccount.id,
        refresh_url: 'https://moonwell-market.com/connect/reauth',
        return_url: 'https://moonwell-market.com/connect/return',
        type: 'account_onboarding'
      }));

      await attempt(summary, `external_account.${sequence}`, () => stripe.accounts.createExternalAccount(connectedAccount.id, {
        external_account: 'btok_us',
        metadata: metadata(context, 'external_accounts', sequence)
      }));
    }

    const destination = context.connectedAccount || connectedAccount?.id;

    if (!destination) {
      continue;
    }

    await attempt(summary, `transfer.${sequence}`, () => stripe.transfers.create({
      amount: scopedAmount(context, 'transfers', sequence, 1200, 12000),
      currency: context.currency,
      destination,
      description: scopedServiceNote(context, 'marketplace_transfers', sequence),
      metadata: metadata(context, 'transfers', sequence)
    }));

    const destinationPayment = await attempt(summary, `destination_charge.${sequence}`, async () => {
      const paymentAmount = Math.max(2000, scopedAmount(context, 'destination_charges', sequence, 6500, 20000));
      const row = await createConfirmedPayment(stripe, context, 'destination_charges', sequence, {
        paymentAmount,
        extra: {
          description: `${scopedCompanyName(context, 'application_fees', sequence)} marketplace commission for ${scopedServiceNote(context, 'seller_orders', sequence)}`,
          transfer_data: {
            destination
          },
          application_fee_amount: Math.min(
            scopedAmount(context, 'application_fees', sequence, 500, 2000),
            Math.max(500, Math.floor(paymentAmount * 0.25))
          )
        }
      });
      return row.paymentIntent;
    });

    const latestChargeId = typeof destinationPayment?.latest_charge === 'string'
      ? destinationPayment.latest_charge
      : destinationPayment?.latest_charge?.id;

    if (!latestChargeId) {
      continue;
    }

    const charge = await attempt(summary, `charge.expanded.${sequence}`, () => stripe.charges.retrieve(latestChargeId, {
      expand: ['application_fee', 'transfer']
    }));

    const feeId = typeof charge?.application_fee === 'string'
      ? charge.application_fee
      : charge?.application_fee?.id;
    const feeAmount = charge?.application_fee && typeof charge.application_fee === 'object'
      ? charge.application_fee.amount
      : null;
    const transferId = typeof charge?.transfer === 'string'
      ? charge.transfer
      : charge?.transfer?.id;
    const transferAmount = charge?.transfer && typeof charge.transfer === 'object'
      ? charge.transfer.amount
      : null;
    const destinationPaymentId = charge?.transfer && typeof charge.transfer === 'object'
      ? charge.transfer.destination_payment
      : null;
    const destinationPaymentDescription = `${scopedCompanyName(context, 'destination_payments', sequence)} connected-account sale for ${scopedServiceNote(context, 'destination_payment_orders', sequence)}`;

    if (feeId) {
      await attempt(summary, `application_fee_refund.${sequence}`, () => stripe.applicationFees.createRefund(feeId, {
        amount: Math.min(feeAmount ?? 500, scopedAmount(context, 'application_fee_refunds', sequence, 500, 200)),
        metadata: metadata(context, 'application_fee_refunds', sequence)
      }));
    }

    if (transferId) {
      await attempt(summary, `transfer.description.${sequence}`, () => stripe.transfers.update(transferId, {
        description: `${scopedCompanyName(context, 'destination_transfers', sequence)} marketplace transfer for ${scopedServiceNote(context, 'destination_transfer_orders', sequence)}`,
        metadata: metadata(context, 'destination_transfers', sequence, {
          originating_payment_intent: destinationPayment.id,
          originating_charge: charge.id
        })
      }));

      if (destinationPaymentId && destination) {
        await attempt(summary, `destination_payment.description.${sequence}`, () => stripe.charges.update(
          destinationPaymentId,
          {
            description: destinationPaymentDescription,
            metadata: metadata(context, 'destination_payments', sequence, {
              originating_payment_intent: destinationPayment.id,
              originating_charge: charge.id,
              application_fee: feeId
            })
          },
          {
            stripeAccount: destination
          }
        ));
      }

      await attempt(summary, `transfer_reversal.${sequence}`, () => stripe.transfers.createReversal(transferId, {
        amount: Math.min(transferAmount ?? 500, scopedAmount(context, 'transfer_reversals', sequence, 500, 200)),
        metadata: metadata(context, 'transfer_reversals', sequence)
      }));
    }
  }

  return summary;
}

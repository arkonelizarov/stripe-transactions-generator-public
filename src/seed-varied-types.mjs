import 'dotenv/config';
import Stripe from 'stripe';

const CONNECTED_ACCOUNT = process.env.STRIPE_CONNECTED_ACCOUNT || 'acct_1TSjNtQ4uspCLGBR';
const COUNT = 30;

const FAILING_METHODS = [
  { id: 'pm_card_chargeDeclined', label: 'generic_decline' },
  { id: 'pm_card_chargeDeclinedInsufficientFunds', label: 'insufficient_funds' },
  { id: 'pm_card_chargeDeclinedFraudulent', label: 'fraudulent' },
  { id: 'pm_card_chargeDeclinedExpiredCard', label: 'expired_card' },
  { id: 'pm_card_chargeDeclinedProcessingError', label: 'processing_error' }
];

function requireTestKey() {
  const secretKey = process.env.STRIPE_SECRET_KEY;

  if (!secretKey) {
    throw new Error('Missing STRIPE_SECRET_KEY. Pass it as an environment variable or add it to .env.');
  }

  if (!secretKey.startsWith('sk_test_')) {
    throw new Error('Refusing to run: STRIPE_SECRET_KEY must be a Stripe test key starting with sk_test_.');
  }

  return secretKey;
}

function runId() {
  return new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
}

function simulatedDate(index) {
  const date = new Date(Date.UTC(2026, 3, 1 + (index % 30)));
  return date.toISOString().slice(0, 10);
}

function amount(index, base, step) {
  const requested = base + index * step + ((index % 7) + 1) * 19;
  return 500 + (requested % 4501);
}

async function createCustomer(stripe, id, category, sequence) {
  return stripe.customers.create({
    email: `sandbox-${category}-${id}-${sequence}@example.com`,
    name: `Sandbox ${category} ${sequence}`,
    metadata: {
      source: 'stripe-sandbox-seeder',
      batch: 'varied-types',
      run_id: id,
      category,
      sequence: String(sequence)
    }
  });
}

async function createDestinationPayments(stripe, id) {
  const rows = [];

  for (let index = 0; index < COUNT; index += 1) {
    const sequence = index + 1;
    const date = simulatedDate(index);
    const customer = await createCustomer(stripe, id, 'payment_customer', sequence);
    const paymentAmount = Math.max(2000, amount(index, 1400, 283));
    const feeAmount = Math.min(paymentAmount, 500 + ((index * 11) % 451));

    const paymentIntent = await stripe.paymentIntents.create(
      {
        amount: paymentAmount,
        currency: 'usd',
        customer: customer.id,
        payment_method: 'pm_card_visa',
        confirm: true,
        automatic_payment_methods: {
          enabled: true,
          allow_redirects: 'never'
        },
        transfer_data: {
          destination: CONNECTED_ACCOUNT
        },
        application_fee_amount: feeAmount,
        description: `Varied batch destination payment ${sequence} (${date})`,
        metadata: {
          source: 'stripe-sandbox-seeder',
          batch: 'varied-types',
          run_id: id,
          category: 'payments_collected_fees_transfers',
          status_plan: 'succeeded',
          simulated_date: date,
          sequence: String(sequence)
        }
      },
      {
        idempotencyKey: `varied-types-destination-payment-${id}-${sequence}`
      }
    );

    const chargeId =
      typeof paymentIntent.latest_charge === 'string'
        ? paymentIntent.latest_charge
        : paymentIntent.latest_charge.id;

    const charge = await stripe.charges.retrieve(chargeId, {
      expand: ['application_fee', 'transfer']
    });
    const transferId = typeof charge.transfer === 'string' ? charge.transfer : charge.transfer?.id;
    const feeId =
      typeof charge.application_fee === 'string'
        ? charge.application_fee
        : charge.application_fee?.id;

    if (transferId) {
      await stripe.transfers.update(transferId, {
        metadata: {
          source: 'stripe-sandbox-seeder',
          batch: 'varied-types',
          run_id: id,
          category: 'transfers',
          simulated_date: date,
          sequence: String(sequence),
          originating_payment_intent: paymentIntent.id,
          originating_charge: charge.id
        }
      });
    }

    rows.push({ paymentIntent, customer, charge, transferId, feeId });
    console.log(
      `payment/success ${sequence}: ${paymentIntent.id} ${paymentIntent.status} customer=${customer.id} transfer=${transferId} fee=${feeId} amount=${paymentAmount}`
    );
  }

  return rows;
}

async function createFailedPayments(stripe, id) {
  const rows = [];

  for (let index = 0; index < 15; index += 1) {
    const sequence = index + 1;
    const date = simulatedDate(COUNT + index);
    const method = FAILING_METHODS[index % FAILING_METHODS.length];
    const customer = await createCustomer(stripe, id, 'failed_payment_customer', sequence);

    try {
      await stripe.paymentIntents.create(
        {
          amount: amount(index, 2100, 337),
          currency: 'usd',
          customer: customer.id,
          payment_method: method.id,
          confirm: true,
          automatic_payment_methods: {
            enabled: true,
            allow_redirects: 'never'
          },
          description: `Varied batch failed payment ${sequence} (${date})`,
          metadata: {
            source: 'stripe-sandbox-seeder',
            batch: 'varied-types',
            run_id: id,
            category: 'payments',
            status_plan: 'failed',
            failure_label: method.label,
            simulated_date: date,
            sequence: String(sequence)
          }
        },
        {
          idempotencyKey: `varied-types-failed-payment-${id}-${sequence}`
        }
      );
    } catch (error) {
      const paymentIntent = error.payment_intent;
      rows.push({ paymentIntent, customer, error });
      console.log(
        `payment/failed ${sequence}: ${paymentIntent?.id ?? 'n/a'} status=${paymentIntent?.status ?? 'error'} customer=${customer.id} reason=${method.label}`
      );
    }
  }

  return rows;
}

async function createOpenPayments(stripe, id) {
  const rows = [];

  for (let index = 0; index < 10; index += 1) {
    const sequence = index + 1;
    const date = simulatedDate(COUNT + 15 + index);
    const customer = await createCustomer(stripe, id, 'open_payment_customer', sequence);
    const paymentIntent = await stripe.paymentIntents.create(
      {
        amount: amount(index, 1800, 229),
        currency: 'usd',
        customer: customer.id,
        description: `Varied batch open payment ${sequence} (${date})`,
        metadata: {
          source: 'stripe-sandbox-seeder',
          batch: 'varied-types',
          run_id: id,
          category: 'payments',
          status_plan: 'requires_payment_method',
          simulated_date: date,
          sequence: String(sequence)
        }
      },
      {
        idempotencyKey: `varied-types-open-payment-${id}-${sequence}`
      }
    );

    rows.push({ paymentIntent, customer });
    console.log(`payment/open ${sequence}: ${paymentIntent.id} ${paymentIntent.status} customer=${customer.id}`);
  }

  return rows;
}

async function createTopups(stripe, id) {
  const rows = [];

  for (let index = 0; index < COUNT; index += 1) {
    const sequence = index + 1;
    const date = simulatedDate(index);
    const topup = await stripe.topups.create(
      {
        amount: amount(index, 1700, 191),
        currency: 'usd',
        description: `Varied batch top-up ${sequence} (${date})`,
        statement_descriptor: 'VARIED TOPUP',
        metadata: {
          source: 'stripe-sandbox-seeder',
          batch: 'varied-types',
          run_id: id,
          category: 'topups',
          status_plan: sequence % 3 === 0 ? 'cancel_attempt' : 'pending',
          simulated_date: date,
          sequence: String(sequence)
        }
      },
      {
        idempotencyKey: `varied-types-topup-${id}-${sequence}`
      }
    );

    let finalTopup = topup;
    if (sequence % 3 === 0 && typeof stripe.topups.cancel === 'function') {
      try {
        finalTopup = await stripe.topups.cancel(topup.id);
      } catch (error) {
        console.log(`topup/cancel-skip ${sequence}: ${topup.id} ${error.message}`);
      }
    }

    rows.push(finalTopup);
    console.log(`topup ${sequence}: ${finalTopup.id} ${finalTopup.status} amount=${finalTopup.amount}`);
  }

  return rows;
}

async function fundConnectedAccount(stripe, id, totalAmount) {
  const charge = await stripe.charges.create(
    {
      amount: totalAmount + 10000,
      currency: 'usd',
      source: 'tok_bypassPending',
      description: `Varied payout funding ${id}`,
      metadata: {
        source: 'stripe-sandbox-seeder',
        batch: 'varied-types',
        run_id: id,
        category: 'payout_funding'
      }
    },
    {
      idempotencyKey: `varied-types-payout-funding-charge-${id}`
    }
  );

  const transfer = await stripe.transfers.create(
    {
      amount: totalAmount + 8000,
      currency: 'usd',
      destination: CONNECTED_ACCOUNT,
      metadata: {
        source: 'stripe-sandbox-seeder',
        batch: 'varied-types',
        run_id: id,
        category: 'payout_funding'
      }
    },
    {
      idempotencyKey: `varied-types-payout-funding-transfer-${id}`
    }
  );

  console.log(`payout/funding: charge=${charge.id} transfer=${transfer.id} amount=${transfer.amount}`);
}

async function createPayouts(stripe, id) {
  const plans = Array.from({ length: COUNT }, (_, index) => ({
    sequence: index + 1,
    amount: amount(index, 800, 173),
    date: simulatedDate(index)
  }));

  await fundConnectedAccount(
    stripe,
    id,
    plans.reduce((total, plan) => total + plan.amount, 0)
  );

  const rows = [];

  for (const plan of plans) {
    const payout = await stripe.payouts.create(
      {
        amount: plan.amount,
        currency: 'usd',
        description: `Varied batch payout ${plan.sequence} (${plan.date})`,
        metadata: {
          source: 'stripe-sandbox-seeder',
          batch: 'varied-types',
          run_id: id,
          category: 'payouts',
          status_plan: plan.sequence % 4 === 0 ? 'cancel_attempt' : 'pending',
          simulated_date: plan.date,
          sequence: String(plan.sequence)
        }
      },
      {
        stripeAccount: CONNECTED_ACCOUNT,
        idempotencyKey: `varied-types-payout-${id}-${plan.sequence}`
      }
    );

    let finalPayout = payout;
    if (plan.sequence % 4 === 0 && typeof stripe.payouts.cancel === 'function') {
      try {
        finalPayout = await stripe.payouts.cancel(payout.id, {}, { stripeAccount: CONNECTED_ACCOUNT });
      } catch (error) {
        console.log(`payout/cancel-skip ${plan.sequence}: ${payout.id} ${error.message}`);
      }
    }

    rows.push(finalPayout);
    console.log(`payout ${plan.sequence}: ${finalPayout.id} ${finalPayout.status} amount=${finalPayout.amount}`);
  }

  return rows;
}

async function main() {
  const id = runId();
  const stripe = new Stripe(requireTestKey(), {
    appInfo: {
      name: 'stripe-sandbox-seeder',
      version: '1.0.0'
    }
  });

  console.log(`Creating varied type batch, run ${id}, connected account ${CONNECTED_ACCOUNT}`);

  const destinationPayments = await createDestinationPayments(stripe, id);
  const failedPayments = await createFailedPayments(stripe, id);
  const openPayments = await createOpenPayments(stripe, id);
  const topups = await createTopups(stripe, id);
  const payouts = await createPayouts(stripe, id);

  console.log('');
  console.log(`Done. run_id=${id}`);
  console.log(`Payments succeeded: ${destinationPayments.length}`);
  console.log(`Payments failed/error: ${failedPayments.length}`);
  console.log(`Payments open: ${openPayments.length}`);
  console.log(`Collected fees linked: ${destinationPayments.filter((row) => row.feeId).length}`);
  console.log(`Transfers linked: ${destinationPayments.filter((row) => row.transferId).length}`);
  console.log(`Top-ups: ${topups.length}`);
  console.log(`Payouts: ${payouts.length}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

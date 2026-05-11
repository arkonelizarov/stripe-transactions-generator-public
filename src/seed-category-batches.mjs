import 'dotenv/config';
import Stripe from 'stripe';

const CONNECTED_ACCOUNT = process.env.STRIPE_CONNECTED_ACCOUNT || 'acct_1TSjNtQ4uspCLGBR';
const COUNT = 30;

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
  const date = new Date(Date.UTC(2026, 0, 1 + index));
  return date.toISOString().slice(0, 10);
}

function amount(index, base, step) {
  const requested = base + index * step + ((index % 5) + 1) * 17;
  return 500 + (requested % 4501);
}

async function createDestinationPayments(stripe, id) {
  const rows = [];

  for (let index = 0; index < COUNT; index += 1) {
    const paymentAmount = amount(index, 1200, 311);
    const feeAmount = Math.min(paymentAmount, 500 + ((index * 13) % 451));
    const date = simulatedDate(index);

    const paymentIntent = await stripe.paymentIntents.create(
      {
        amount: paymentAmount,
        currency: 'usd',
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
        description: `Sandbox payment/category batch ${index + 1} (${date})`,
        metadata: {
          source: 'stripe-sandbox-seeder',
          batch: 'category-30',
          run_id: id,
          category: 'payments_collected_fees_transfers',
          simulated_date: date,
          sequence: String(index + 1)
        },
        expand: ['latest_charge.application_fee']
      },
      {
        idempotencyKey: `category-30-payment-${id}-${index + 1}`
      }
    );

    const latestChargeId =
      typeof paymentIntent.latest_charge === 'string'
        ? paymentIntent.latest_charge
        : paymentIntent.latest_charge.id;

    const charge = await stripe.charges.retrieve(latestChargeId, {
      expand: ['application_fee', 'transfer']
    });

    const applicationFee =
      typeof charge.application_fee === 'string'
        ? { id: charge.application_fee }
        : charge.application_fee;

    const transferId =
      typeof charge.transfer === 'string'
        ? charge.transfer
        : charge.transfer?.id;

    if (transferId) {
      await stripe.transfers.update(transferId, {
        metadata: {
          source: 'stripe-sandbox-seeder',
          batch: 'category-30',
          run_id: id,
          category: 'transfers',
          simulated_date: date,
          sequence: String(index + 1),
          originating_payment_intent: paymentIntent.id
        }
      });
    }

    rows.push({
      sequence: index + 1,
      date,
      payment: paymentIntent.id,
      charge: charge.id,
      transfer: transferId,
      fee: applicationFee?.id,
      amount: paymentAmount,
      feeAmount
    });

    console.log(
      `payment ${index + 1}: ${paymentIntent.id} charge=${charge.id} transfer=${transferId} fee=${applicationFee?.id} amount=${paymentAmount} fee=${feeAmount} date=${date}`
    );
  }

  return rows;
}

async function createTopups(stripe, id) {
  const rows = [];

  for (let index = 0; index < COUNT; index += 1) {
    const topupAmount = amount(index, 2000, 227);
    const date = simulatedDate(index);

    const topup = await stripe.topups.create(
      {
        amount: topupAmount,
        currency: 'usd',
        description: `Sandbox top-up/category batch ${index + 1} (${date})`,
        statement_descriptor: 'SANDBOX TOPUP',
        metadata: {
          source: 'stripe-sandbox-seeder',
          batch: 'category-30',
          run_id: id,
          category: 'topups',
          simulated_date: date,
          sequence: String(index + 1)
        }
      },
      {
        idempotencyKey: `category-30-topup-${id}-${index + 1}`
      }
    );

    rows.push({ sequence: index + 1, date, topup: topup.id, amount: topupAmount, status: topup.status });
    console.log(`topup ${index + 1}: ${topup.id} ${topup.status} amount=${topupAmount} date=${date}`);
  }

  return rows;
}

async function fundConnectedAccountForPayouts(stripe, id, totalAmount) {
  const charge = await stripe.charges.create(
    {
      amount: totalAmount + 5000,
      currency: 'usd',
      source: 'tok_bypassPending',
      description: `Sandbox payout funding/category batch ${id}`,
      metadata: {
        source: 'stripe-sandbox-seeder',
        batch: 'category-30',
        run_id: id,
        category: 'payout_funding'
      }
    },
    {
      idempotencyKey: `category-30-payout-funding-charge-${id}`
    }
  );

  const transfer = await stripe.transfers.create(
    {
      amount: totalAmount + 3000,
      currency: 'usd',
      destination: CONNECTED_ACCOUNT,
      metadata: {
        source: 'stripe-sandbox-seeder',
        batch: 'category-30',
        run_id: id,
        category: 'payout_funding'
      }
    },
    {
      idempotencyKey: `category-30-payout-funding-transfer-${id}`
    }
  );

  console.log(`payout funding: charge=${charge.id} transfer=${transfer.id} amount=${transfer.amount}`);
}

async function createPayouts(stripe, id) {
  const payoutPlans = Array.from({ length: COUNT }, (_, index) => ({
    sequence: index + 1,
    amount: amount(index, 900, 193),
    date: simulatedDate(index)
  }));
  const totalAmount = payoutPlans.reduce((total, plan) => total + plan.amount, 0);

  await fundConnectedAccountForPayouts(stripe, id, totalAmount);

  const rows = [];

  for (const plan of payoutPlans) {
    const payout = await stripe.payouts.create(
      {
        amount: plan.amount,
        currency: 'usd',
        description: `Sandbox payout/category batch ${plan.sequence} (${plan.date})`,
        metadata: {
          source: 'stripe-sandbox-seeder',
          batch: 'category-30',
          run_id: id,
          category: 'payouts',
          simulated_date: plan.date,
          sequence: String(plan.sequence)
        }
      },
      {
        stripeAccount: CONNECTED_ACCOUNT,
        idempotencyKey: `category-30-payout-${id}-${plan.sequence}`
      }
    );

    rows.push({ sequence: plan.sequence, date: plan.date, payout: payout.id, amount: plan.amount, status: payout.status });
    console.log(`payout ${plan.sequence}: ${payout.id} ${payout.status} amount=${plan.amount} date=${plan.date}`);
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

  console.log(`Creating category batch, run ${id}, connected account ${CONNECTED_ACCOUNT}`);
  console.log('');
  console.log('Payments + collected fees + transfers');
  const payments = await createDestinationPayments(stripe, id);

  console.log('');
  console.log('Top-ups');
  const topups = await createTopups(stripe, id);

  console.log('');
  console.log('Payouts');
  const payouts = await createPayouts(stripe, id);

  console.log('');
  console.log(`Done. run_id=${id}`);
  console.log(`Payments: ${payments.length}`);
  console.log(`Collected fees: ${payments.filter((row) => row.fee).length}`);
  console.log(`Transfers from destination charges: ${payments.filter((row) => row.transfer).length}`);
  console.log(`Top-ups: ${topups.length}`);
  console.log(`Payouts: ${payouts.length}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

import 'dotenv/config';
import Stripe from 'stripe';

const PAYOUTS = [
  { amount: 500, currency: 'usd' },
  { amount: 875, currency: 'usd' },
  { amount: 1200, currency: 'usd' },
  { amount: 1999, currency: 'usd' },
  { amount: 2500, currency: 'usd' },
  { amount: 3200, currency: 'usd' },
  { amount: 3750, currency: 'usd' },
  { amount: 4200, currency: 'usd' },
  { amount: 4750, currency: 'usd' },
  { amount: 5000, currency: 'usd' }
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

function neededByCurrency(payouts) {
  return payouts.reduce((totals, payout) => {
    totals[payout.currency] = (totals[payout.currency] ?? 0) + payout.amount;
    return totals;
  }, {});
}

function availableByCurrency(balance) {
  return balance.available.reduce((totals, entry) => {
    totals[entry.currency] = (totals[entry.currency] ?? 0) + entry.amount;
    return totals;
  }, {});
}

async function ensureBalance(stripe, required, id) {
  const balance = await stripe.balance.retrieve();
  const available = availableByCurrency(balance);

  for (const [currency, amount] of Object.entries(required)) {
    const current = available[currency] ?? 0;
    const missing = amount - current;

    if (missing <= 0) {
      console.log(`Available ${currency.toUpperCase()}: ${current}. No top-up needed.`);
      continue;
    }

    const topupAmount = Math.min(5000, Math.max(500, missing + 500));

    const topup = await stripe.topups.create(
      {
        amount: topupAmount,
        currency,
        description: `Sandbox payout funding ${id}`,
        statement_descriptor: 'SANDBOX PAYOUT',
        metadata: {
          source: 'stripe-sandbox-seeder',
          flow: 'payout_funding',
          run_id: id
        }
      },
      {
        idempotencyKey: `sandbox-payout-funding-${id}-${currency}`
      }
    );

    console.log(`Top-up: ${topup.id} ${topup.amount} ${currency.toUpperCase()} ${topup.status}`);
  }
}

async function main() {
  const id = runId();
  const stripe = new Stripe(requireTestKey(), {
    appInfo: {
      name: 'stripe-sandbox-seeder',
      version: '1.0.0'
    }
  });

  console.log(`Creating ${PAYOUTS.length} Stripe test payouts, run ${id}`);
  await ensureBalance(stripe, neededByCurrency(PAYOUTS), id);

  console.log('');
  console.log('Payouts:');

  const created = [];

  for (let index = 0; index < PAYOUTS.length; index += 1) {
    const plan = PAYOUTS[index];
    const payout = await stripe.payouts.create(
      {
        amount: plan.amount,
        currency: plan.currency,
        description: `Sandbox payout ${index + 1}`,
        metadata: {
          source: 'stripe-sandbox-seeder',
          flow: 'payout',
          run_id: id,
          sequence: String(index + 1)
        }
      },
      {
        idempotencyKey: `sandbox-payout-${id}-${index + 1}`
      }
    );

    created.push(payout);
    console.log(`- ${payout.id} ${payout.status} ${payout.amount} ${payout.currency.toUpperCase()}`);
  }

  console.log('');
  console.log(`Done. Payouts created: ${created.length}.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

import 'dotenv/config';
import Stripe from 'stripe';

const COUNT = 30;
const FAILURE_BANKS = [
  { label: 'no_account', accountNumber: '000111111116' },
  { label: 'account_closed', accountNumber: '000111111113' },
  { label: 'insufficient_funds', accountNumber: '000222222227' },
  { label: 'debit_not_authorized', accountNumber: '000333333335' },
  { label: 'invalid_currency', accountNumber: '000444444440' }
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

function amount(index) {
  return 500 + ((index * 211 + ((index % 6) + 1) * 23) % 4501);
}

async function createFailureToken(stripe, accountNumber) {
  return stripe.tokens.create({
    bank_account: {
      country: 'US',
      currency: 'usd',
      routing_number: '110000000',
      account_number: accountNumber
    }
  });
}

async function main() {
  const id = runId();
  const stripe = new Stripe(requireTestKey(), {
    appInfo: {
      name: 'stripe-sandbox-seeder',
      version: '1.0.0'
    }
  });

  console.log(`Creating platform payouts for main account, run ${id}`);

  const payouts = [];

  for (let index = 0; index < COUNT; index += 1) {
    const sequence = index + 1;
    const payout = await stripe.payouts.create(
      {
        amount: amount(index),
        currency: 'usd',
        destination: 'btok_us',
        description: `Main account platform payout ${sequence}`,
        metadata: {
          source: 'stripe-sandbox-seeder',
          batch: 'platform-payouts',
          run_id: id,
          category: 'payouts',
          status_plan: 'standard_bank_token',
          simulated_date: simulatedDate(index),
          sequence: String(sequence)
        }
      },
      {
        idempotencyKey: `platform-payout-${id}-${sequence}`
      }
    );

    payouts.push(payout);
    console.log(`payout ${sequence}: ${payout.id} ${payout.status} ${payout.amount} ${payout.currency.toUpperCase()}`);
  }

  for (let index = 0; index < FAILURE_BANKS.length; index += 1) {
    const bank = FAILURE_BANKS[index];
    try {
      const token = await createFailureToken(stripe, bank.accountNumber);
      const payout = await stripe.payouts.create({
        amount: 750 + index * 225,
        currency: 'usd',
        destination: token.id,
        description: `Main account payout failure test ${bank.label}`,
        metadata: {
          source: 'stripe-sandbox-seeder',
          batch: 'platform-payouts',
          run_id: id,
          category: 'payouts',
          status_plan: 'failure_test',
          failure_label: bank.label,
          simulated_date: simulatedDate(COUNT + index),
          sequence: `failure-${index + 1}`
        }
      });

      payouts.push(payout);
      console.log(`payout failure-test ${bank.label}: ${payout.id} ${payout.status} ${payout.amount} ${payout.currency.toUpperCase()}`);
    } catch (error) {
      console.log(`payout failure-test ${bank.label}: skipped - ${error.message}`);
    }
  }

  console.log('');
  console.log(`Done. run_id=${id}. Payouts created on main account: ${payouts.length}.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

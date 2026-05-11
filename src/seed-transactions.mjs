import 'dotenv/config';
import Stripe from 'stripe';

const TEST_PAYMENT_METHODS = [
  { id: 'pm_card_visa', label: 'Visa success' },
  { id: 'pm_card_mastercard', label: 'Mastercard success' },
  { id: 'pm_card_amex', label: 'Amex success' },
  { id: 'pm_card_discover', label: 'Discover success' }
];

const FAILURE_PAYMENT_METHODS = [
  { id: 'pm_card_chargeDeclined', label: 'Generic decline' },
  { id: 'pm_card_chargeDeclinedInsufficientFunds', label: 'Insufficient funds' }
];

function parseArgs(argv) {
  const args = {};

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];

    if (!token.startsWith('--')) {
      continue;
    }

    const [rawKey, inlineValue] = token.slice(2).split('=', 2);
    const nextValue = argv[index + 1];

    if (inlineValue !== undefined) {
      args[rawKey] = inlineValue;
    } else if (nextValue && !nextValue.startsWith('--')) {
      args[rawKey] = nextValue;
      index += 1;
    } else {
      args[rawKey] = true;
    }
  }

  return args;
}

function positiveInteger(value, fallback, name) {
  const parsed = Number.parseInt(value ?? fallback, 10);

  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }

  return parsed;
}

function currencyCode(value) {
  const normalized = String(value ?? 'usd').trim().toLowerCase();

  if (!/^[a-z]{3}$/.test(normalized)) {
    throw new Error('currency must be a 3-letter ISO currency code, for example usd or eur.');
  }

  return normalized;
}

async function createCustomer(stripe, runId) {
  return stripe.customers.create({
    email: `sandbox-seeder+${runId}@example.com`,
    name: `Sandbox Seeder ${runId}`,
    metadata: {
      source: 'stripe-sandbox-seeder',
      run_id: runId
    }
  });
}

async function createPaymentIntent(stripe, params) {
  const { amount, currency, customerId, paymentMethod, runId, sequence } = params;

  return stripe.paymentIntents.create(
    {
      amount,
      currency,
      customer: customerId,
      payment_method: paymentMethod.id,
      confirm: true,
      automatic_payment_methods: {
        enabled: true,
        allow_redirects: 'never'
      },
      description: `Sandbox seeded payment ${sequence}`,
      metadata: {
        source: 'stripe-sandbox-seeder',
        run_id: runId,
        sequence: String(sequence),
        payment_method_label: paymentMethod.label
      }
    },
    {
      idempotencyKey: `sandbox-seeder-${runId}-${sequence}`
    }
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const secretKey = process.env.STRIPE_SECRET_KEY;

  if (!secretKey) {
    throw new Error('Missing STRIPE_SECRET_KEY. Add it to .env first.');
  }

  if (!secretKey.startsWith('sk_test_')) {
    throw new Error('Refusing to run: STRIPE_SECRET_KEY must be a Stripe test key starting with sk_test_.');
  }

  const count = positiveInteger(args.count, process.env.DEFAULT_COUNT ?? 5, 'count');
  const amount = positiveInteger(args.amount, process.env.DEFAULT_AMOUNT ?? 2500, 'amount');
  const currency = currencyCode(args.currency ?? process.env.DEFAULT_CURRENCY ?? 'usd');
  const includeFailures = Boolean(args['include-failures']);
  const runId = args['run-id'] || new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);

  const stripe = new Stripe(secretKey, {
    appInfo: {
      name: 'stripe-sandbox-seeder',
      version: '1.0.0'
    }
  });

  console.log(`Creating ${count} Stripe test transaction(s): ${amount} ${currency.toUpperCase()}, run ${runId}`);

  const customer = await createCustomer(stripe, runId);
  console.log(`Customer: ${customer.id}`);

  const pool = includeFailures
    ? [...TEST_PAYMENT_METHODS, ...FAILURE_PAYMENT_METHODS]
    : TEST_PAYMENT_METHODS;

  const results = [];

  for (let sequence = 1; sequence <= count; sequence += 1) {
    const paymentMethod = pool[(sequence - 1) % pool.length];

    try {
      const paymentIntent = await createPaymentIntent(stripe, {
        amount,
        currency,
        customerId: customer.id,
        paymentMethod,
        runId,
        sequence
      });

      results.push({
        sequence,
        id: paymentIntent.id,
        status: paymentIntent.status,
        method: paymentMethod.label
      });

      console.log(`#${sequence}: ${paymentIntent.id} ${paymentIntent.status} (${paymentMethod.label})`);
    } catch (error) {
      const paymentIntent = error.payment_intent;

      results.push({
        sequence,
        id: paymentIntent?.id ?? 'n/a',
        status: paymentIntent?.status ?? 'error',
        method: paymentMethod.label,
        message: error.message
      });

      console.log(`#${sequence}: ${paymentIntent?.id ?? 'n/a'} failed (${paymentMethod.label}) - ${error.message}`);
    }
  }

  const succeeded = results.filter((result) => result.status === 'succeeded').length;
  const failed = results.length - succeeded;

  console.log('');
  console.log(`Done. Succeeded: ${succeeded}. Failed/error: ${failed}.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

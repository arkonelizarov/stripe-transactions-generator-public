import 'dotenv/config';
import Stripe from 'stripe';

const SCENARIOS = [
  { amount: 700, currency: 'usd', method: 'pm_card_visa', label: 'small card payment' },
  { amount: 1299, currency: 'usd', method: 'pm_card_mastercard', label: 'starter purchase' },
  { amount: 2500, currency: 'usd', method: 'pm_card_amex', label: 'standard purchase' },
  { amount: 4899, currency: 'usd', method: 'pm_card_discover', label: 'larger purchase' },
  { amount: 5000, currency: 'usd', method: 'pm_card_visa', label: 'premium purchase' },
  { amount: 1550, currency: 'eur', method: 'pm_card_mastercard', label: 'euro purchase' },
  { amount: 3750, currency: 'eur', method: 'pm_card_visa', label: 'euro bundle' }
];

const REFUNDS = [
  { sourceIndex: 0, amount: 700, reason: 'requested_by_customer', label: 'full small refund' },
  { sourceIndex: 2, amount: 1000, reason: 'requested_by_customer', label: 'partial standard refund' },
  { sourceIndex: 4, amount: 2500, reason: 'duplicate', label: 'partial premium refund' },
  { sourceIndex: 5, amount: 1550, reason: 'requested_by_customer', label: 'full euro refund' }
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

async function createPayment(stripe, customer, scenario, id, sequence) {
  return stripe.paymentIntents.create(
    {
      amount: scenario.amount,
      currency: scenario.currency,
      customer: customer.id,
      payment_method: scenario.method,
      confirm: true,
      automatic_payment_methods: {
        enabled: true,
        allow_redirects: 'never'
      },
      description: `Sandbox input ${sequence}: ${scenario.label}`,
      metadata: {
        source: 'stripe-sandbox-seeder',
        flow: 'input',
        run_id: id,
        sequence: String(sequence),
        label: scenario.label
      }
    },
    {
      idempotencyKey: `sandbox-in-${id}-${sequence}`
    }
  );
}

async function createRefund(stripe, paymentIntent, refund, id, sequence) {
  return stripe.refunds.create(
    {
      payment_intent: paymentIntent.id,
      amount: refund.amount,
      reason: refund.reason,
      metadata: {
        source: 'stripe-sandbox-seeder',
        flow: 'output',
        run_id: id,
        sequence: String(sequence),
        label: refund.label,
        original_payment_intent: paymentIntent.id
      }
    },
    {
      idempotencyKey: `sandbox-out-${id}-${sequence}`
    }
  );
}

async function main() {
  const id = runId();
  const stripe = new Stripe(requireTestKey(), {
    appInfo: {
      name: 'stripe-sandbox-seeder',
      version: '1.0.0'
    }
  });

  console.log(`Creating mixed input/output Stripe test transactions, run ${id}`);

  const customer = await stripe.customers.create({
    email: `sandbox-seeder-mixed+${id}@example.com`,
    name: `Sandbox Mixed Seeder ${id}`,
    metadata: {
      source: 'stripe-sandbox-seeder',
      run_id: id
    }
  });

  console.log(`Customer: ${customer.id}`);
  console.log('');
  console.log('Inputs:');

  const payments = [];

  for (let index = 0; index < SCENARIOS.length; index += 1) {
    const payment = await createPayment(stripe, customer, SCENARIOS[index], id, index + 1);
    payments.push(payment);
    console.log(
      `+ ${payment.id} ${payment.status} ${SCENARIOS[index].amount} ${SCENARIOS[index].currency.toUpperCase()} (${SCENARIOS[index].label})`
    );
  }

  console.log('');
  console.log('Outputs:');

  const refunds = [];

  for (let index = 0; index < REFUNDS.length; index += 1) {
    const refundPlan = REFUNDS[index];
    const payment = payments[refundPlan.sourceIndex];
    const refund = await createRefund(stripe, payment, refundPlan, id, index + 1);
    refunds.push(refund);
    console.log(
      `- ${refund.id} ${refund.status} ${refund.amount} ${refund.currency.toUpperCase()} from ${payment.id} (${refundPlan.label})`
    );
  }

  console.log('');
  console.log(`Done. Inputs: ${payments.length}. Outputs/refunds: ${refunds.length}.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

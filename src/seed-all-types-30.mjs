import 'dotenv/config';
import Stripe from 'stripe';
import {
  scopedAddress,
  scopedAmount,
  scopedCardPaymentMethod,
  scopedCompanyName,
  scopedCustomerName,
  scopedProductName,
  scopedServiceNote
} from './stages/shared.mjs';
import { sendTelegramMessage } from './telegram.mjs';

const CONNECTED_ACCOUNT = process.env.STRIPE_CONNECTED_ACCOUNT;
const CURRENCY = process.env.ALL_TYPES_CURRENCY || 'usd';
const DEFAULT_COUNT = 30;
const DEFAULT_HOURLY_MIN = 10;
const DEFAULT_HOURLY_MAX = 15;
const DEFAULT_BALANCE_TOPUP_MIN = 500;
const DEFAULT_BALANCE_TOPUP_MAX = 5000;
const TOPUP_SOURCE = process.env.STRIPE_TOPUP_SOURCE || (CURRENCY === 'usd' ? 'btok_us_verified' : undefined);
const PAYOUT_DESTINATION = process.env.STRIPE_PAYOUT_DESTINATION || 'btok_us';
let cachedConnectedAccount = null;

const PAYMENT_METHOD_TOKEN_BY_ALIAS = {
  pm_card_visa: 'tok_visa',
  pm_card_mastercard: 'tok_mastercard',
  pm_card_amex: 'tok_amex',
  pm_card_discover: 'tok_discover',
  pm_card_diners: 'tok_diners',
  pm_card_jcb: 'tok_jcb'
};

function positiveInteger(value, fallback, name) {
  const parsed = Number.parseInt(value ?? fallback, 10);

  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }

  return parsed;
}

function integerBetween(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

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

function contextFor(id) {
  return {
    runId: id,
    stage: 'all-types'
  };
}

function allTypesAmount(id, category, sequence, base, spread = 9000) {
  return scopedAmount(contextFor(id), category, sequence, base, spread);
}

function indexes(countOrIndexes) {
  return Array.isArray(countOrIndexes)
    ? countOrIndexes
    : Array.from({ length: countOrIndexes }, (_, index) => index);
}

const HOURLY_EVENT_TYPES = [
  { type: 'payment', cost: 1, weight: 4 },
  { type: 'topup', cost: 1, weight: 2 },
  { type: 'payout', cost: 1, weight: 2 },
  { type: 'cash_balance', cost: 1, weight: 1 },
  { type: 'dispute_source', cost: 1, weight: 1 },
  { type: 'refund', cost: 2, weight: 2 },
  { type: 'destination_charge', cost: 3, weight: 2 }
];

function weightedPick(types) {
  const total = types.reduce((sum, item) => sum + item.weight, 0);
  let cursor = Math.random() * total;

  for (const item of types) {
    cursor -= item.weight;

    if (cursor <= 0) {
      return item;
    }
  }

  return types.at(-1);
}

function hourlyPlan(targetTotal) {
  const plan = [];
  let budget = 0;

  while (budget < targetTotal) {
    const remaining = targetTotal - budget;
    const candidates = HOURLY_EVENT_TYPES.filter((item) => item.cost <= remaining);
    const picked = weightedPick(candidates.length > 0 ? candidates : HOURLY_EVENT_TYPES);
    plan.push(picked.type);
    budget += picked.cost;
  }

  return { plan, budget };
}

function isBalanceError(error) {
  return /balance|funds|top-ups are limited|payout/i.test(error.message || '');
}

async function notifyBalanceError(id, context, error) {
  if (!isBalanceError(error)) {
    return;
  }

  await sendTelegramMessage([
    'Stripe generator balance alert',
    `run_id: ${id}`,
    `context: ${context}`,
    `currency: ${CURRENCY.toUpperCase()}`,
    `error: ${error.message}`
  ].join('\n'));
}

const FEE_STUDIOS = [
  'Moonwell Market',
  'Cactus Ledger',
  'Velvet Terminal',
  'Orbit Bazaar',
  'Pixel Pantry',
  'Copper Basket',
  'Lemon Vault',
  'Neon Counter',
  'Rocket Till',
  'Sunny Checkout'
];

const FEE_ITEMS = [
  'artisan coffee beans',
  'midnight SaaS seats',
  'limited edition hoodies',
  'ceramic desk dinosaurs',
  'premium ramen bundles',
  'indie game keys',
  'smart plant sensors',
  'festival snack boxes',
  'loyalty points bundle',
  'cloud bakery preorder'
];

const FEE_REASONS = [
  'marketplace commission',
  'platform service fee',
  'seller success fee',
  'order orchestration fee',
  'creator payout fee',
  'checkout concierge fee',
  'inventory matchmaking fee',
  'subscription marketplace fee',
  'same-day settlement fee',
  'partner revenue share'
];

function matrixPick(values, sequence, multiplier) {
  return values[(sequence * multiplier + sequence) % values.length];
}

function collectedFeeDescription(id, sequence) {
  const context = contextFor(id);
  const studio = `${scopedCompanyName(context, 'collected_fee_studios', sequence)} / ${matrixPick(FEE_STUDIOS, sequence, 7)}`;
  const item = matrixPick(FEE_ITEMS, sequence, 11);
  const reason = matrixPick(FEE_REASONS, sequence, 13);

  return `${studio} ${reason} for ${scopedProductName(context, 'collected_fee_items', sequence)} and ${item} order #${1000 + sequence}`;
}

async function ensureConnectedAccount(stripe, id, sequence) {
  if (CONNECTED_ACCOUNT) {
    return CONNECTED_ACCOUNT;
  }

  if (cachedConnectedAccount) {
    return cachedConnectedAccount;
  }

  const context = contextFor(id);
  const sellerName = scopedCustomerName(context, 'auto_connected_account_people', sequence);
  const account = await stripe.accounts.create({
    type: 'custom',
    country: 'US',
    email: `seller-${id}-${sequence}@example.com`,
    business_type: 'individual',
    business_profile: {
      name: scopedCompanyName(context, 'auto_connected_accounts', sequence),
      product_description: `${scopedCompanyName(context, 'auto_connected_account_profiles', sequence)} marketplace seller`,
      mcc: '5734',
      url: `https://moonwell-market.com/hourly-sellers/${sequence}`
    },
    individual: {
      first_name: sellerName.split(' ')[0],
      last_name: sellerName.split(' ').slice(1).join(' ') || 'Sandbox',
      email: `seller-${id}-${sequence}@example.com`,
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
    metadata: {
      source: 'stripe-sandbox-seeder',
      batch: 'all-types-30',
      run_id: id,
      category: 'auto_connected_accounts',
      sequence: String(sequence)
    }
  });

  await stripe.accounts.createExternalAccount(account.id, {
    external_account: 'btok_us'
  });

  cachedConnectedAccount = account.id;
  console.log(`fee/transfer: auto-created connected account ${cachedConnectedAccount}`);
  return cachedConnectedAccount;
}

function wait(milliseconds) {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

async function retrieveChargeWithConnectLinks(stripe, chargeId) {
  let charge = null;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    charge = await stripe.charges.retrieve(chargeId, {
      expand: ['application_fee', 'transfer']
    });

    if (charge.application_fee || charge.transfer) {
      return charge;
    }

    await wait(750);
  }

  return charge;
}

async function availableBalanceAmount(stripe, currency) {
  const balance = await stripe.balance.retrieve();
  return balance.available.find((entry) => entry.currency === currency)?.amount ?? 0;
}

async function createCustomer(stripe, id, category, sequence) {
  const context = contextFor(id);
  const person = scopedCustomerName(context, category, sequence);
  const defaultPaymentMethodAlias = scopedCardPaymentMethod(context, `${category}_default_payment_methods`, sequence);
  const defaultPaymentToken = PAYMENT_METHOD_TOKEN_BY_ALIAS[defaultPaymentMethodAlias] || 'tok_visa';
  const defaultPaymentMethod = await stripe.paymentMethods.create({
    type: 'card',
    card: {
      token: defaultPaymentToken
    },
    billing_details: {
      name: person,
      email: `${person.toLowerCase().replaceAll(' ', '.')}+all-types-${category}-${id}-${sequence}@example.com`,
      address: scopedAddress(context, category, sequence)
    },
    metadata: {
      source: 'stripe-sandbox-seeder',
      batch: 'all-types-30',
      run_id: id,
      category: `${category}_primary_payment_methods`,
      sequence: String(sequence)
    }
  });

  const customer = await stripe.customers.create({
    email: `${person.toLowerCase().replaceAll(' ', '.')}+all-types-${category}-${id}-${sequence}@example.com`,
    name: person,
    description: `${scopedCompanyName(context, category, sequence)} all-types customer for ${category.replaceAll('_', ' ')}`,
    address: scopedAddress(context, category, sequence),
    metadata: {
      source: 'stripe-sandbox-seeder',
      batch: 'all-types-30',
      run_id: id,
      category,
      sequence: String(sequence)
    }
  });

  await stripe.paymentMethods.attach(defaultPaymentMethod.id, {
    customer: customer.id
  });

  return stripe.customers.update(customer.id, {
    invoice_settings: {
      default_payment_method: defaultPaymentMethod.id
    }
  });
}

async function createConfirmedPayment(stripe, id, options) {
  const { category, sequence, paymentMethod, paymentAmount, extra = {}, extraMetadata = {} } = options;
  const context = contextFor(id);
  const date = simulatedDate(sequence - 1);
  const customer = await createCustomer(stripe, id, `${category}_customer`, sequence);

  const paymentIntent = await stripe.paymentIntents.create(
    {
      amount: paymentAmount,
      currency: CURRENCY,
      customer: customer.id,
      payment_method: paymentMethod ?? scopedCardPaymentMethod(context, category, sequence),
      confirm: true,
      automatic_payment_methods: {
        enabled: true,
        allow_redirects: 'never'
      },
      description: `${scopedServiceNote(context, category, sequence)} on ${date}`,
      metadata: {
        source: 'stripe-sandbox-seeder',
        batch: 'all-types-30',
        run_id: id,
        category,
        simulated_date: date,
        sequence: String(sequence),
        ...extraMetadata
      },
      ...extra
    },
    {
      idempotencyKey: `all-types-30-${category}-payment-${id}-${sequence}`
    }
  );

  return { customer, paymentIntent };
}

async function createPayments(stripe, id, count) {
  const rows = [];

  for (const index of indexes(count)) {
    const sequence = index + 1;
    const row = await createConfirmedPayment(stripe, id, {
      category: 'payments',
      sequence,
      paymentAmount: allTypesAmount(id, 'payments', sequence, 1100)
    });
    rows.push(row);
    console.log(`payment ${sequence}: ${row.paymentIntent.id} ${row.paymentIntent.status} amount=${row.paymentIntent.amount}`);
  }

  return rows;
}

async function createRefunds(stripe, id, count) {
  const rows = [];

  for (const index of indexes(count)) {
    const sequence = index + 1;
    const paymentAmount = allTypesAmount(id, 'refund_source_payments', sequence, 2200);
    const row = await createConfirmedPayment(stripe, id, {
      category: 'refund_source_payments',
      sequence,
      paymentAmount
    });

    const refundAmount = index % 3 === 0
      ? paymentAmount
      : Math.min(paymentAmount, allTypesAmount(id, 'refunds', sequence, 100, Math.max(200, paymentAmount - 100)));
    const refund = await stripe.refunds.create(
      {
        payment_intent: row.paymentIntent.id,
        amount: refundAmount,
        reason: index % 5 === 0 ? 'duplicate' : 'requested_by_customer',
        metadata: {
          source: 'stripe-sandbox-seeder',
          batch: 'all-types-30',
          run_id: id,
          category: 'refunds',
          simulated_date: simulatedDate(index),
          sequence: String(sequence),
          original_payment_intent: row.paymentIntent.id
        }
      },
      {
        idempotencyKey: `all-types-30-refund-${id}-${sequence}`
      }
    );

    rows.push({ ...row, refund });
    console.log(`refund ${sequence}: ${refund.id} ${refund.status} amount=${refund.amount} payment=${row.paymentIntent.id}`);
  }

  return rows;
}

async function createDestinationCharges(stripe, id, count) {
  const rows = [];

  for (const index of indexes(count)) {
    const sequence = index + 1;
    const connectedAccount = await ensureConnectedAccount(stripe, id, sequence);
    const paymentAmount = Math.max(2000, allTypesAmount(id, 'collected_fees_transfers', sequence, 1700, 14000));
    const feeAmount = Math.min(
      allTypesAmount(id, 'collected_fees', sequence, 500, 700),
      Math.max(500, Math.floor(paymentAmount * 0.25))
    );
    const row = await createConfirmedPayment(stripe, id, {
      category: 'collected_fees_transfers',
      sequence,
      paymentAmount,
      extraMetadata: {
        collected_fee_description: collectedFeeDescription(id, sequence)
      },
      extra: {
        description: collectedFeeDescription(id, sequence),
        transfer_data: {
          destination: connectedAccount
        },
        application_fee_amount: feeAmount
      }
    });

    const latestChargeId =
      typeof row.paymentIntent.latest_charge === 'string'
        ? row.paymentIntent.latest_charge
        : row.paymentIntent.latest_charge.id;

    const charge = await retrieveChargeWithConnectLinks(stripe, latestChargeId);

    const transferId = typeof charge.transfer === 'string' ? charge.transfer : charge.transfer?.id;
    const destinationPaymentId = charge.transfer && typeof charge.transfer === 'object'
      ? charge.transfer.destination_payment
      : null;
    const feeId =
      typeof charge.application_fee === 'string'
        ? charge.application_fee
        : charge.application_fee?.id;

    if (transferId) {
      await stripe.transfers.update(transferId, {
        description: `${scopedCompanyName(contextFor(id), 'destination_transfers', sequence)} marketplace transfer for ${scopedServiceNote(contextFor(id), 'destination_transfer_orders', sequence)}`,
        metadata: {
          source: 'stripe-sandbox-seeder',
          batch: 'all-types-30',
          run_id: id,
          category: 'transfers',
          simulated_date: simulatedDate(index),
          sequence: String(sequence),
          originating_payment_intent: row.paymentIntent.id,
          originating_charge: charge.id
        }
      });

      if (destinationPaymentId) {
        await stripe.charges.update(
          destinationPaymentId,
          {
            description: `${scopedCompanyName(contextFor(id), 'destination_payments', sequence)} connected-account sale for ${scopedServiceNote(contextFor(id), 'destination_payment_orders', sequence)}`,
            metadata: {
              source: 'stripe-sandbox-seeder',
              batch: 'all-types-30',
              run_id: id,
              category: 'destination_payments',
              simulated_date: simulatedDate(index),
              sequence: String(sequence),
              originating_payment_intent: row.paymentIntent.id,
              originating_charge: charge.id,
              application_fee: feeId ?? ''
            }
          },
          {
            stripeAccount: connectedAccount
          }
        );
      }
    }

    rows.push({ ...row, charge, transferId, feeId });
    console.log(`fee/transfer ${sequence}: payment=${row.paymentIntent.id} transfer=${transferId} fee=${feeId} amount=${row.paymentIntent.amount} fee_amount=${feeAmount}`);
  }

  return rows;
}

async function createTopups(stripe, id, count) {
  const rows = [];

  for (const index of indexes(count)) {
    const sequence = index + 1;
    const topup = await stripe.topups.create(
      {
        amount: allTypesAmount(id, 'topups', sequence, 1800, 12000),
        currency: CURRENCY,
        ...(TOPUP_SOURCE ? { source: TOPUP_SOURCE } : {}),
        description: `${scopedCompanyName(contextFor(id), 'topups', sequence)} balance top-up for ${scopedProductName(contextFor(id), 'topups', sequence)}`,
        statement_descriptor: 'ALL TYPES',
        metadata: {
          source: 'stripe-sandbox-seeder',
          batch: 'all-types-30',
          run_id: id,
          category: 'topups',
          simulated_date: simulatedDate(index),
          sequence: String(sequence)
        }
      },
      {
        idempotencyKey: `all-types-30-topup-${id}-${sequence}`
      }
    );

    rows.push(topup);
    console.log(`topup ${sequence}: ${topup.id} ${topup.status} amount=${topup.amount}`);
  }

  return rows;
}

async function createBalanceMaintenanceTopup(stripe, id, sequence, amount) {
  const topup = await stripe.topups.create(
    {
      amount,
      currency: CURRENCY,
      ...(TOPUP_SOURCE ? { source: TOPUP_SOURCE } : {}),
      description: `${scopedCompanyName(contextFor(id), 'balance_maintenance_topups', sequence)} hourly balance refill for payout runway`,
      statement_descriptor: 'BALANCE REFILL',
      metadata: {
        source: 'stripe-sandbox-seeder',
        batch: 'all-types-30',
        run_id: id,
        category: 'balance_maintenance_topups',
        simulated_date: simulatedDate(sequence - 1),
        sequence: String(sequence)
      }
    },
    {
      idempotencyKey: `all-types-30-balance-maintenance-topup-${id}-${sequence}`
    }
  );

  console.log(`balance-topup ${sequence}: ${topup.id} ${topup.status} amount=${topup.amount}`);
  return topup;
}

async function createPlatformPayouts(stripe, id, count) {
  const rows = [];

  for (const index of indexes(count)) {
    const sequence = index + 1;
    const available = await availableBalanceAmount(stripe, CURRENCY);
    const desiredAmount = allTypesAmount(id, 'payouts', sequence, 1200, 2800);
    const payoutAmount = Math.min(desiredAmount, Math.max(0, available - 500));

    if (payoutAmount < 100) {
      throw new Error(`Available ${CURRENCY} balance is too low for a payout right now: ${available}. The hourly maintenance top-up has been created and will become available after Stripe processing.`);
    }

    const payout = await stripe.payouts.create(
      {
        amount: payoutAmount,
        currency: CURRENCY,
        destination: PAYOUT_DESTINATION,
        description: `${scopedCompanyName(contextFor(id), 'payouts', sequence)} supplier payout for ${scopedProductName(contextFor(id), 'payouts', sequence)}`,
        metadata: {
          source: 'stripe-sandbox-seeder',
          batch: 'all-types-30',
          run_id: id,
          category: 'payouts',
          simulated_date: simulatedDate(index),
          sequence: String(sequence)
        }
      },
      {
        idempotencyKey: `all-types-30-platform-payout-${id}-${sequence}`
      }
    );

    rows.push(payout);
    console.log(`payout ${sequence}: ${payout.id} ${payout.status} amount=${payout.amount}`);
  }

  return rows;
}

async function createCashBalances(stripe, id, count) {
  const rows = [];

  for (const index of indexes(count)) {
    const sequence = index + 1;
    const customer = await createCustomer(stripe, id, 'cash_balance_customers', sequence);

    await stripe.customers.updateCashBalance(customer.id, {
      settings: {
        reconciliation_mode: 'manual'
      }
    });

    const funding = await stripe.testHelpers.customers.fundCashBalance(customer.id, {
      amount: allTypesAmount(id, 'cash_balance_fundings', sequence, 1800, 12000),
      currency: CURRENCY,
      reference: scopedServiceNote(contextFor(id), 'cash_balance_bank_transfers', sequence)
    });

    rows.push({ customer, funding });
    console.log(`cash-balance ${sequence}: customer=${customer.id} funding=${funding.id} amount=${funding.net_amount ?? funding.amount ?? 'n/a'}`);
  }

  return rows;
}

async function createDisputes(stripe, id, count) {
  const rows = [];

  for (const index of indexes(count)) {
    const sequence = index + 1;
    const row = await createConfirmedPayment(stripe, id, {
      category: 'dispute_source_payments',
      sequence,
      paymentMethod: 'pm_card_createDispute',
      paymentAmount: allTypesAmount(id, 'dispute_source_payments', sequence, 2500)
    });

    rows.push(row);
    console.log(`dispute-source ${sequence}: payment=${row.paymentIntent.id} charge=${row.paymentIntent.latest_charge}`);
  }

  return rows;
}

async function runHourlyBalanced(stripe, id, targetTotal, balanceTopupAmount) {
  const { plan, budget } = hourlyPlan(targetTotal);
  const totals = {
    balanceTopups: 0,
    payments: 0,
    refunds: 0,
    destinationCharges: 0,
    topups: 0,
    payouts: 0,
    cashBalances: 0,
    disputeSources: 0
  };

  console.log(`Creating balance maintenance top-up amount=${balanceTopupAmount} ${CURRENCY.toUpperCase()}, run ${id}`);
  console.log('');

  try {
    await createBalanceMaintenanceTopup(stripe, id, 1, balanceTopupAmount);
    totals.balanceTopups += 1;
  } catch (error) {
    console.log(`balance-topup 1: failed - ${error.message}`);
    await notifyBalanceError(id, 'hourly balance maintenance top-up', error);
  }

  console.log('');
  console.log(`Creating balanced hourly transaction budget target=${targetTotal}, planned=${budget}, events=${plan.length}, run ${id}`);
  console.log(`Plan: ${plan.join(', ')}`);
  console.log('');

  for (let index = 0; index < plan.length; index += 1) {
    const sequence = index + 1;
    const type = plan[index];
    console.log(`event ${sequence}/${plan.length}: ${type}`);

    try {
      if (type === 'payment') {
        totals.payments += (await createPayments(stripe, id, [index])).length;
      } else if (type === 'refund') {
        totals.refunds += (await createRefunds(stripe, id, [index])).length;
      } else if (type === 'destination_charge') {
        totals.destinationCharges += (await createDestinationCharges(stripe, id, [index])).length;
      } else if (type === 'topup') {
        totals.topups += (await createTopups(stripe, id, [index])).length;
      } else if (type === 'payout') {
        totals.payouts += (await createPlatformPayouts(stripe, id, [index])).length;
      } else if (type === 'cash_balance') {
        totals.cashBalances += (await createCashBalances(stripe, id, [index])).length;
      } else if (type === 'dispute_source') {
        totals.disputeSources += (await createDisputes(stripe, id, [index])).length;
      }
    } catch (error) {
      console.log(`${type} ${sequence}: failed - ${error.message}`);
      await notifyBalanceError(id, `hourly ${type} event ${sequence}`, error);
    }

    console.log('');
  }

  console.log('');
  console.log(`Done. run_id=${id}`);
  console.log(`Planned transaction budget: ${budget}`);
  console.log(`Balance maintenance top-ups: ${totals.balanceTopups}`);
  console.log(`Payments: ${totals.payments}`);
  console.log(`Refunds: ${totals.refunds}`);
  console.log(`Collected fee / transfer events: ${totals.destinationCharges}`);
  console.log(`Top-ups: ${totals.topups}`);
  console.log(`Payouts: ${totals.payouts}`);
  console.log(`Customer cash balances funded: ${totals.cashBalances}`);
  console.log(`Dispute source payments: ${totals.disputeSources}`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const min = positiveInteger(args.min, process.env.HOURLY_TRANSACTIONS_MIN ?? DEFAULT_HOURLY_MIN, 'min');
  const max = positiveInteger(args.max, process.env.HOURLY_TRANSACTIONS_MAX ?? DEFAULT_HOURLY_MAX, 'max');
  const balanceTopupMin = positiveInteger(args['balance-topup-min'], process.env.BALANCE_TOPUP_MIN ?? DEFAULT_BALANCE_TOPUP_MIN, 'balance-topup-min');
  const balanceTopupMax = positiveInteger(args['balance-topup-max'], process.env.BALANCE_TOPUP_MAX ?? DEFAULT_BALANCE_TOPUP_MAX, 'balance-topup-max');
  const balanceTopupAmount = args['balance-topup-amount']
    ? positiveInteger(args['balance-topup-amount'], null, 'balance-topup-amount')
    : integerBetween(Math.min(balanceTopupMin, balanceTopupMax), Math.max(balanceTopupMin, balanceTopupMax));
  const total = args.total
    ? positiveInteger(args.total, null, 'total')
    : (args.min || args.max || process.env.HOURLY_TRANSACTIONS_MIN || process.env.HOURLY_TRANSACTIONS_MAX
      ? integerBetween(Math.min(min, max), Math.max(min, max))
      : null);
  const count = total ? null : positiveInteger(args.count, process.env.ALL_TYPES_COUNT ?? DEFAULT_COUNT, 'count');
  const id = runId();
  const stripe = new Stripe(requireTestKey(), {
    appInfo: {
      name: 'stripe-sandbox-seeder',
      version: '1.0.0'
    }
  });

  if (total) {
    await runHourlyBalanced(stripe, id, total, balanceTopupAmount);
    return;
  }

  console.log(`Creating ${count} each for all supported transaction types in interleaved order, run ${id}`);
  console.log('');

  const payments = [];
  const refunds = [];
  const destinationCharges = [];
  const topups = [];
  const payouts = [];
  const cashBalances = [];
  const disputeSources = [];

  for (let index = 0; index < count; index += 1) {
    const sequence = index + 1;
    console.log(`round ${sequence}/${count}`);

    payments.push(...await createPayments(stripe, id, [index]));
    refunds.push(...await createRefunds(stripe, id, [index]));

    try {
      destinationCharges.push(...await createDestinationCharges(stripe, id, [index]));
    } catch (error) {
      console.log(`fee/transfer ${sequence}: failed - ${error.message}`);
    }

    try {
      topups.push(...await createTopups(stripe, id, [index]));
    } catch (error) {
      console.log(`topup ${sequence}: failed - ${error.message}`);
    }

    try {
      payouts.push(...await createPlatformPayouts(stripe, id, [index]));
    } catch (error) {
      console.log(`payout ${sequence}: failed - ${error.message}`);
      await notifyBalanceError(id, `legacy payout round ${sequence}`, error);
    }

    try {
      cashBalances.push(...await createCashBalances(stripe, id, [index]));
    } catch (error) {
      console.log(`cash-balance ${sequence}: failed - ${error.message}`);
    }

    try {
      disputeSources.push(...await createDisputes(stripe, id, [index]));
    } catch (error) {
      console.log(`dispute-source ${sequence}: failed - ${error.message}`);
    }

    console.log('');
  }

  console.log('');
  console.log(`Done. run_id=${id}`);
  console.log(`Payments: ${payments.length}`);
  console.log(`Refunds: ${refunds.length}`);
  console.log(`Collected fees linked: ${destinationCharges.filter((row) => row.feeId).length}`);
  console.log(`Transfers linked: ${destinationCharges.filter((row) => row.transferId).length}`);
  console.log(`Top-ups: ${topups.length}`);
  console.log(`Payouts: ${payouts.length}`);
  console.log(`Customer cash balances funded: ${cashBalances.length}`);
  console.log(`Dispute source payments: ${disputeSources.length}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

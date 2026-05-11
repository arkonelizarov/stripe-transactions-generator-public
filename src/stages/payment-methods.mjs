import {
  attempt,
  createConfirmedPayment,
  createCustomer,
  createSummary,
  metadata,
  scopedAddress,
  scopedAmount,
  scopedCustomerName
} from './shared.mjs';

export const stageName = 'payment-methods';

const CARD_TOKENS = [
  ['visa', 'tok_visa'],
  ['mastercard', 'tok_mastercard'],
  ['amex', 'tok_amex'],
  ['discover', 'tok_discover'],
  ['diners', 'tok_diners'],
  ['jcb', 'tok_jcb']
];

function billingDetails(context, category, sequence) {
  const person = scopedCustomerName(context, category, sequence);

  return {
    name: person,
    email: `${person.toLowerCase().replaceAll(' ', '.')}@example.com`,
    address: scopedAddress(context, category, sequence)
  };
}

export async function run(stripe, baseContext) {
  const context = { ...baseContext, stage: stageName };
  const summary = createSummary(stageName);

  for (let index = 0; index < context.count; index += 1) {
    const sequence = index + 1;
    console.log(`  round ${sequence}/${context.count}`);

    const customer = await attempt(summary, `customer.${sequence}`, () => createCustomer(stripe, context, 'customers', sequence));

    const cardPaymentMethods = [];

    for (const [brand, token] of CARD_TOKENS) {
      const paymentMethod = await attempt(summary, `payment_method.card.${brand}.${sequence}`, () => stripe.paymentMethods.create({
        type: 'card',
        card: {
          token
        },
        billing_details: billingDetails(context, `card_payment_methods_${brand}`, sequence),
        metadata: metadata(context, `card_payment_methods_${brand}`, sequence)
      }));

      if (paymentMethod) {
        cardPaymentMethods.push(paymentMethod);
      }
    }

    const cardPaymentMethod = cardPaymentMethods[0];

    if (customer && cardPaymentMethod) {
      await attempt(summary, `payment_method.attach_card.${sequence}`, () => stripe.paymentMethods.attach(cardPaymentMethod.id, {
        customer: customer.id
      }));

      await attempt(summary, `customer.primary_card.${sequence}`, () => stripe.customers.update(customer.id, {
        invoice_settings: {
          default_payment_method: cardPaymentMethod.id
        }
      }));

      await attempt(summary, `setup_intent.card.${sequence}`, () => stripe.setupIntents.create({
        customer: customer.id,
        payment_method: cardPaymentMethod.id,
        confirm: true,
        usage: 'off_session',
        automatic_payment_methods: {
          enabled: true,
          allow_redirects: 'never'
        },
        metadata: metadata(context, 'card_setup_intents', sequence)
      }));
    }

    if (customer) {
      await attempt(summary, `setup_intent.3ds.${sequence}`, () => stripe.setupIntents.create({
        customer: customer.id,
        payment_method: 'pm_card_threeDSecure2Required',
        confirm: true,
        usage: 'off_session',
        return_url: 'https://example.com/setup/return',
        metadata: metadata(context, 'three_ds_setup_intents', sequence)
      }));
    }

    await attempt(summary, `payment.insufficient_funds.${sequence}`, async () => {
      const row = await createConfirmedPayment(stripe, context, 'insufficient_funds_payments', sequence, {
        paymentMethod: 'pm_card_chargeDeclinedInsufficientFunds',
        paymentAmount: scopedAmount(context, 'insufficient_funds_payments', sequence, 2100),
        allowPaymentError: true
      });
      return row.paymentIntent;
    });

    const sepaPaymentMethod = await attempt(summary, `payment_method.sepa_debit.${sequence}`, () => stripe.paymentMethods.create({
      type: 'sepa_debit',
      sepa_debit: {
        iban: 'DE89370400440532013000'
      },
      billing_details: billingDetails(context, 'sepa_payment_methods', sequence),
      metadata: metadata(context, 'sepa_payment_methods', sequence)
    }));

    if (customer && sepaPaymentMethod) {
      await attempt(summary, `setup_intent.sepa_mandate.${sequence}`, () => stripe.setupIntents.create({
        customer: customer.id,
        payment_method: sepaPaymentMethod.id,
        payment_method_types: ['sepa_debit'],
        confirm: true,
        mandate_data: {
          customer_acceptance: {
            type: 'online',
            online: {
              ip_address: '127.0.0.1',
              user_agent: 'Stripe Transactions Generator'
            }
          }
        },
        metadata: metadata(context, 'sepa_mandates', sequence)
      }));
    }
  }

  return summary;
}

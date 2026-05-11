import {
  attempt,
  createCustomer,
  createSummary,
  metadata,
  scopedAmount,
  scopedCompanyName,
  scopedCustomerName,
  scopedServiceNote
} from './shared.mjs';

export const stageName = 'issuing';

function cardholderName(context, category, sequence) {
  return scopedCustomerName(context, category, sequence)
    .replace(/[^A-Za-z .'-]/g, '')
    .slice(0, 24)
    .trim();
}

function issuingAddress(sequence) {
  return {
    line1: `${200 + sequence} Mission Street`,
    city: 'San Francisco',
    state: 'CA',
    postal_code: '94105',
    country: 'US'
  };
}

function merchant(context, category, sequence) {
  return {
    name: scopedCompanyName(context, category, sequence).slice(0, 22),
    city: 'San Francisco',
    state: 'CA',
    country: 'US',
    postal_code: '94105',
    category: 'computer_software_stores',
    network_id: `net_${sequence}`,
    terminal_id: `term_${sequence}`
  };
}

export async function run(stripe, baseContext) {
  const context = { ...baseContext, stage: stageName };
  const summary = createSummary(stageName);

  for (let index = 0; index < context.count; index += 1) {
    const sequence = index + 1;
    console.log(`  round ${sequence}/${context.count}`);

    const customer = await attempt(summary, `customer.funding_instructions.${sequence}`, () => createCustomer(stripe, context, 'funding_instruction_customers', sequence));

    if (customer) {
      await attempt(summary, `funding_instructions.${sequence}`, () => stripe.customers.createFundingInstructions(customer.id, {
        currency: context.currency,
        funding_type: 'bank_transfer',
        bank_transfer: {
          type: 'us_bank_transfer'
        }
      }));
    }

    const holder = await attempt(summary, `issuing.cardholder.${sequence}`, () => stripe.issuing.cardholders.create({
      type: 'individual',
      name: cardholderName(context, 'issuing_cardholders', sequence),
      email: `${scopedCustomerName(context, 'issuing_cardholder_emails', sequence).toLowerCase().replaceAll(' ', '.')}+issuing@example.com`,
      phone_number: '+18005550199',
      billing: {
        address: issuingAddress(sequence)
      },
      individual: {
        first_name: cardholderName(context, 'issuing_cardholders', sequence).split(' ')[0],
        last_name: cardholderName(context, 'issuing_cardholders', sequence).split(' ').slice(1).join(' ') || 'Sandbox',
        dob: {
          day: 1,
          month: 1,
          year: 1990
        },
        card_issuing: {
          user_terms_acceptance: {
            date: Math.floor(Date.now() / 1000),
            ip: '127.0.0.1',
            user_agent: 'Stripe Transactions Generator'
          }
        }
      },
      status: 'active',
      metadata: metadata(context, 'issuing_cardholders', sequence)
    }));

    const card = holder && await attempt(summary, `issuing.card.${sequence}`, () => stripe.issuing.cards.create({
      cardholder: holder.id,
      currency: context.currency,
      type: 'virtual',
      status: 'active',
      second_line: scopedCompanyName(context, 'issuing_cards', sequence).slice(0, 24),
      metadata: metadata(context, 'issuing_cards', sequence)
    }));

    if (!card) {
      continue;
    }

    const authorization = await attempt(summary, `issuing.authorization.${sequence}`, () => stripe.testHelpers.issuing.authorizations.create({
      card: card.id,
      amount: scopedAmount(context, 'issuing_authorizations', sequence, 1800, 9000),
      currency: context.currency,
      merchant_amount: scopedAmount(context, 'issuing_authorizations_merchant', sequence, 1800, 9000),
      merchant_currency: context.currency,
      merchant_data: merchant(context, 'issuing_authorizations', sequence)
    }));

    if (authorization) {
      await attempt(summary, `issuing.authorization.approve.${sequence}`, () => stripe.issuing.authorizations.approve(authorization.id));
    }

    const transaction = await attempt(summary, `issuing.transaction.force_capture.${sequence}`, () => stripe.testHelpers.issuing.transactions.createForceCapture({
      card: card.id,
      amount: scopedAmount(context, 'issuing_force_captures', sequence, 2100, 9000),
      currency: context.currency,
      merchant_data: merchant(context, 'issuing_force_captures', sequence),
      purchase_details: {
        receipt: [
          {
            description: scopedServiceNote(context, 'issuing_receipt_lines', sequence),
            quantity: 1,
            total: scopedAmount(context, 'issuing_receipt_totals', sequence, 2100, 9000),
            unit_cost: scopedAmount(context, 'issuing_receipt_unit_costs', sequence, 2100, 9000)
          }
        ]
      }
    }));

    if (transaction) {
      const dispute = await attempt(summary, `issuing.dispute.${sequence}`, () => stripe.issuing.disputes.create({
        transaction: transaction.id,
        evidence: {
          reason: 'fraudulent',
          fraudulent: {
            explanation: scopedServiceNote(context, 'issuing_dispute_explanations', sequence)
          }
        },
        metadata: metadata(context, 'issuing_disputes', sequence)
      }));

      if (dispute) {
        await attempt(summary, `issuing.dispute.submit.${sequence}`, () => stripe.issuing.disputes.submit(dispute.id));
      }
    }
  }

  return summary;
}

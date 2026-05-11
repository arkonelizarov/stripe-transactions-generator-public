import {
  attempt,
  createCustomer,
  createSummary,
  metadata,
  scopedServiceNote
} from './shared.mjs';

export const stageName = 'financial-connections';

export async function run(stripe, baseContext) {
  const context = { ...baseContext, stage: stageName };
  const summary = createSummary(stageName);

  for (let index = 0; index < context.count; index += 1) {
    const sequence = index + 1;
    console.log(`  round ${sequence}/${context.count}`);

    const customer = await attempt(summary, `customer.financial_connections.${sequence}`, () => createCustomer(stripe, context, 'financial_connections_customers', sequence, {
      description: scopedServiceNote(context, 'financial_connections_account_holders', sequence)
    }));

    const session = customer && await attempt(summary, `financial_connections.session.${sequence}`, () => stripe.financialConnections.sessions.create({
      account_holder: {
        type: 'customer',
        customer: customer.id
      },
      permissions: ['balances', 'ownership', 'payment_method', 'transactions'],
      prefetch: ['balances', 'ownership', 'transactions'],
      filters: {
        countries: ['US'],
        account_subcategories: ['checking', 'savings']
      },
      return_url: 'https://moonwell-market.com/financial-connections/return'
    }));

    if (session) {
      await attempt(summary, `financial_connections.session.retrieve.${sequence}`, () => stripe.financialConnections.sessions.retrieve(session.id, {
        expand: ['accounts']
      }));
    }

    await attempt(summary, `financial_connections.accounts.list.${sequence}`, async () => {
      const accounts = await stripe.financialConnections.accounts.list({ limit: 3 });
      return {
        id: accounts.data[0]?.id ?? 'no_linked_financial_accounts_yet',
        object: 'financial_connections.account.list'
      };
    });

    await attempt(summary, `financial_connections.transactions.list.${sequence}`, async () => {
      const accounts = await stripe.financialConnections.accounts.list({ limit: 1 });
      const account = accounts.data[0];

      if (!account) {
        return {
          id: 'no_linked_financial_account_for_transactions_yet',
          object: 'financial_connections.transaction.list'
        };
      }

      const transactions = await stripe.financialConnections.transactions.list({
        account: account.id,
        limit: 3
      });

      return {
        id: transactions.data[0]?.id ?? 'no_financial_connection_transactions_yet',
        object: 'financial_connections.transaction.list'
      };
    });
  }

  return summary;
}

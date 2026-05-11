import 'dotenv/config';
import { createStripe, parseArgs, positiveInteger } from './stages/shared.mjs';
import { sendTelegramMessage } from './telegram.mjs';

async function countCreatedSince(listPromise, since) {
  let count = 0;

  for await (const item of listPromise) {
    if (wasCreatedSince(item, since)) {
      count += 1;
    }
  }

  return count;
}

function runIdTimestamp(item) {
  const runId = item?.metadata?.run_id || '';
  const match = String(runId).match(/20\d{12}/);

  if (!match) {
    return null;
  }

  const value = match[0];
  const date = new Date(Date.UTC(
    Number(value.slice(0, 4)),
    Number(value.slice(4, 6)) - 1,
    Number(value.slice(6, 8)),
    Number(value.slice(8, 10)),
    Number(value.slice(10, 12)),
    Number(value.slice(12, 14))
  ));

  return Math.floor(date.getTime() / 1000);
}

function wasCreatedSince(item, since) {
  if (typeof item?.created === 'number') {
    return item.created >= since;
  }

  const timestamp = runIdTimestamp(item);
  return typeof timestamp === 'number' && timestamp >= since;
}

async function countProductsWithFeatures(stripe, products, since) {
  let marketing = 0;
  let entitlementAttachments = 0;

  for (const product of products) {
    if (wasCreatedSince(product, since) && (product.marketing_features || []).length > 0) {
      marketing += 1;
    }

    for await (const feature of stripe.products.listFeatures(product.id, { limit: 100 })) {
      if (wasCreatedSince(feature.entitlement_feature, since)) {
        entitlementAttachments += 1;
      }
    }
  }

  return { marketing, entitlementAttachments };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const hours = positiveInteger(args.hours, process.env.DAILY_SUMMARY_HOURS ?? 24, 'hours');
  const since = Math.floor(Date.now() / 1000) - hours * 60 * 60;
  const stripe = createStripe();
  const products = [];

  for await (const product of stripe.products.list({ limit: 100 })) {
    products.push(product);
  }

  const productFeatureCounts = await countProductsWithFeatures(stripe, products, since);
  const counts = {
    payments: await countCreatedSince(stripe.paymentIntents.list({ limit: 100 }), since),
    refunds: await countCreatedSince(stripe.refunds.list({ limit: 100 }), since),
    topups: await countCreatedSince(stripe.topups.list({ limit: 100 }), since),
    payouts: await countCreatedSince(stripe.payouts.list({ limit: 100 }), since),
    transfers: await countCreatedSince(stripe.transfers.list({ limit: 100 }), since),
    applicationFees: await countCreatedSince(stripe.applicationFees.list({ limit: 100 }), since),
    customers: await countCreatedSince(stripe.customers.list({ limit: 100 }), since),
    products: products.filter((product) => wasCreatedSince(product, since)).length,
    prices: await countCreatedSince(stripe.prices.list({ limit: 100 }), since),
    coupons: await countCreatedSince(stripe.coupons.list({ limit: 100 }), since),
    taxRates: await countCreatedSince(stripe.taxRates.list({ limit: 100 }), since),
    shippingRates: await countCreatedSince(stripe.shippingRates.list({ limit: 100 }), since),
    entitlementFeatures: await countCreatedSince(stripe.entitlements.features.list({ limit: 100 }), since),
    productMarketingFeatures: productFeatureCounts.marketing,
    productEntitlementAttachments: productFeatureCounts.entitlementAttachments
  };

  const message = [
    `Stripe generator daily summary (${hours}h)`,
    `Payments: ${counts.payments}`,
    `Refunds: ${counts.refunds}`,
    `Top-ups: ${counts.topups}`,
    `Payouts: ${counts.payouts}`,
    `Transfers: ${counts.transfers}`,
    `Collected fees: ${counts.applicationFees}`,
    `Customers: ${counts.customers}`,
    `Products: ${counts.products}`,
    `Prices: ${counts.prices}`,
    `Coupons: ${counts.coupons}`,
    `Tax rates: ${counts.taxRates}`,
    `Shipping rates: ${counts.shippingRates}`,
    `Entitlement features: ${counts.entitlementFeatures}`,
    `Products with marketing features: ${counts.productMarketingFeatures}`,
    `Product-feature attachments: ${counts.productEntitlementAttachments}`
  ].join('\n');

  console.log(message);
  await sendTelegramMessage(message);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

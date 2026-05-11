import 'dotenv/config';
import {
  attempt,
  createStripe,
  createSummary,
  metadata,
  parseArgs,
  positiveInteger,
  runId,
  scopedAmount,
  scopedDiscountName,
  scopedFeatureLookupKey,
  scopedFeatureName,
  scopedMarketingFeatures,
  scopedProductDescription,
  scopedProductImageAsset,
  scopedProductName,
  scopedShippingName,
  scopedTaxRateParams,
  uniqueCouponTerms
} from './stages/shared.mjs';

const stageName = 'catalog';
const DEFAULT_CATALOG_DAILY_MIN = 2;
const DEFAULT_CATALOG_DAILY_MAX = 3;

function integerBetween(min, max) {
  return min + Math.floor(Math.random() * (max - min + 1));
}

async function attachEntitlementFeatures(stripe, summary, product, context, sequence, featureCount) {
  for (let offset = 0; offset < featureCount; offset += 1) {
    const feature = await attempt(summary, `entitlement_feature.${sequence}.${offset + 1}`, () => stripe.entitlements.features.create({
      name: scopedFeatureName(context, 'entitlement_features', sequence, offset),
      lookup_key: scopedFeatureLookupKey(context, 'entitlement_features', sequence, offset),
      metadata: metadata(context, 'entitlement_features', sequence, {
        product_id: product.id,
        feature_offset: String(offset)
      })
    }));

    if (feature) {
      await attempt(summary, `product_feature.${sequence}.${offset + 1}`, () => stripe.products.createFeature(product.id, {
        entitlement_feature: feature.id
      }));
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const min = positiveInteger(args.min, process.env.CATALOG_DAILY_MIN ?? DEFAULT_CATALOG_DAILY_MIN, 'min');
  const max = positiveInteger(args.max, process.env.CATALOG_DAILY_MAX ?? DEFAULT_CATALOG_DAILY_MAX, 'max');
  const count = args.count || process.env.CATALOG_COUNT
    ? positiveInteger(args.count, process.env.CATALOG_COUNT, 'count')
    : integerBetween(Math.min(min, max), Math.max(min, max));
  const context = {
    runId: args['run-id'] || runId(),
    stage: stageName,
    count,
    currency: args.currency || process.env.STAGED_CURRENCY || process.env.ALL_TYPES_CURRENCY || 'usd'
  };
  const featureCount = positiveInteger(args.features, process.env.CATALOG_FEATURES_PER_PRODUCT ?? 3, 'features');
  const stripe = createStripe();
  const summary = createSummary(stageName);

  console.log(`Catalog seed run_id=${context.runId} count=${context.count} currency=${context.currency}`);
  console.log('');

  for (let index = 0; index < context.count; index += 1) {
    const sequence = index + 1;
    console.log(`catalog bundle ${sequence}/${context.count}`);

    const product = await attempt(summary, `product.${sequence}`, async () => {
      const name = scopedProductName(context, 'products', sequence, 'Catalogue Plan');
      const image = await scopedProductImageAsset(stripe, context, 'products', sequence, 'Catalogue Plan');
      return stripe.products.create({
        name,
        description: scopedProductDescription(context, 'products', sequence, 'product catalogue, pricing table, and entitlement testing'),
        images: [image.url],
        marketing_features: scopedMarketingFeatures(context, 'marketing_features', sequence),
        metadata: metadata(context, 'products', sequence, {
          image_validated: 'true',
          image_unique: 'true',
          image_hosted_by: 'stripe_files',
          image_file_id: image.fileId,
          image_file_link_id: image.fileLinkId,
          image_source_final_url: image.sourceFinalUrl
        })
      });
    });

    if (product) {
      await attachEntitlementFeatures(stripe, summary, product, context, sequence, featureCount);

      await attempt(summary, `price.one_time.${sequence}`, () => stripe.prices.create({
        product: product.id,
        unit_amount: scopedAmount(context, 'one_time_prices', sequence, 2400, 18000),
        currency: context.currency,
        metadata: metadata(context, 'one_time_prices', sequence)
      }));

      await attempt(summary, `price.monthly.${sequence}`, () => stripe.prices.create({
        product: product.id,
        unit_amount: scopedAmount(context, 'monthly_prices', sequence, 1900, 12000),
        currency: context.currency,
        recurring: { interval: 'month' },
        metadata: metadata(context, 'monthly_prices', sequence)
      }));

      await attempt(summary, `price.yearly.${sequence}`, () => stripe.prices.create({
        product: product.id,
        unit_amount: scopedAmount(context, 'yearly_prices', sequence, 19000, 90000),
        currency: context.currency,
        recurring: { interval: 'year' },
        metadata: metadata(context, 'yearly_prices', sequence)
      }));
    }

    await attempt(summary, `coupon.${sequence}`, async () => stripe.coupons.create({
      ...await uniqueCouponTerms(stripe, context, 'coupons', sequence),
      name: scopedDiscountName(context, 'coupons', sequence),
      metadata: metadata(context, 'coupons', sequence, {
        terms_varied: 'true'
      })
    }));

    await attempt(summary, `tax_rate.${sequence}`, () => stripe.taxRates.create({
      ...scopedTaxRateParams(context, 'tax_rates', sequence),
      metadata: metadata(context, 'tax_rates', sequence)
    }));

    await attempt(summary, `shipping_rate.${sequence}`, () => stripe.shippingRates.create({
      display_name: scopedShippingName(context, 'shipping_rates', sequence),
      type: 'fixed_amount',
      fixed_amount: {
        amount: scopedAmount(context, 'shipping_rates', sequence, 500, 3000),
        currency: context.currency
      },
      metadata: metadata(context, 'shipping_rates', sequence)
    }));

    console.log('');
  }

  console.log(`Done. ${summary.stage}: created=${summary.created.length}, skipped=${summary.skipped.length}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

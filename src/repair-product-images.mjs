import 'dotenv/config';
import {
  createStripe,
  isStripeHostedProductImageUrl,
  metadata,
  parseArgs,
  runId,
  uniqueProductImageAssetForName,
  validateProductImageUrl
} from './stages/shared.mjs';

const stageName = 'product-image-repair';

function firstImage(product) {
  return product.images?.[0] || '';
}

async function imageStatus(product, seen) {
  const imageUrl = firstImage(product);

  if (!imageUrl) {
    return {
      imageUrl,
      valid: false,
      duplicate: false,
      stripeHosted: false,
      reason: 'missing image'
    };
  }

  const validation = await validateProductImageUrl(imageUrl);
  const sourceFinalUrl = product.metadata?.image_source_final_url || validation.finalUrl;
  const duplicate = validation.valid && (
    seen.hostedFinalUrls.has(validation.finalUrl)
    || seen.sourceFinalUrls.has(sourceFinalUrl)
  );

  if (validation.valid) {
    seen.hostedFinalUrls.add(validation.finalUrl);
    seen.sourceFinalUrls.add(sourceFinalUrl);
  }

  return {
    imageUrl,
    valid: validation.valid,
    duplicate,
    stripeHosted: isStripeHostedProductImageUrl(imageUrl),
    sourceFinalUrl,
    reason: !validation.valid
      ? 'invalid image'
      : duplicate
        ? 'duplicate image'
        : !isStripeHostedProductImageUrl(imageUrl)
          ? 'external image url'
          : ''
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const stripe = createStripe();
  const context = {
    runId: args['run-id'] || runId(),
    stage: stageName,
    count: 1,
    currency: args.currency || process.env.STAGED_CURRENCY || process.env.ALL_TYPES_CURRENCY || 'usd'
  };
  const seen = {
    hostedFinalUrls: new Set(),
    sourceFinalUrls: new Set()
  };
  const repairs = [];

  for await (const product of stripe.products.list({ limit: 100 })) {
    const status = await imageStatus(product, seen);

    if (!status.valid || status.duplicate || !status.stripeHosted) {
      repairs.push({ product, status });
    }
  }

  console.log(`Product image repair run_id=${context.runId}`);
  console.log(`Products needing repair: ${repairs.length}`);

  for (let index = 0; index < repairs.length; index += 1) {
    const { product, status } = repairs[index];
    const sequence = index + 1;
    const name = product.name || `Repaired Product ${sequence}`;
    console.log(`  repairing ${product.id}: ${status.reason}`);

    const image = await uniqueProductImageAssetForName(stripe, name, context, 'products', sequence, product.id);
    await stripe.products.update(product.id, {
      images: [image.url],
      metadata: metadata(context, 'products', sequence, {
        image_validated: 'true',
        image_unique: 'true',
        image_hosted_by: 'stripe_files',
        image_repaired_at: new Date().toISOString(),
        image_repair_reason: status.reason,
        image_file_id: image.fileId,
        image_file_link_id: image.fileLinkId,
        image_source_final_url: image.sourceFinalUrl
      })
    });

    const validation = await validateProductImageUrl(image.url);

    if (!validation.valid) {
      throw new Error(`Repair produced invalid image for ${product.id}`);
    }

    console.log(`  ok ${product.id}: ${image.fileLinkId}`);
  }

  console.log(`Done. repaired=${repairs.length}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

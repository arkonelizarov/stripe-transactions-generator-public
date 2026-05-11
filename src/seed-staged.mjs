import 'dotenv/config';
import {
  createStripe,
  parseArgs,
  positiveInteger,
  runId
} from './stages/shared.mjs';
import * as core from './stages/core.mjs';
import * as billing from './stages/billing.mjs';
import * as checkout from './stages/checkout.mjs';
import * as paymentMethods from './stages/payment-methods.mjs';
import * as connect from './stages/connect.mjs';
import * as fraudRisk from './stages/fraud-risk.mjs';
import * as tax from './stages/tax.mjs';
import * as identityFiles from './stages/identity-files.mjs';
import * as issuing from './stages/issuing.mjs';
import * as financialConnections from './stages/financial-connections.mjs';

const STAGES = {
  [core.stageName]: core.run,
  [billing.stageName]: billing.run,
  [checkout.stageName]: checkout.run,
  [paymentMethods.stageName]: paymentMethods.run,
  [connect.stageName]: connect.run,
  [fraudRisk.stageName]: fraudRisk.run,
  [tax.stageName]: tax.run,
  [identityFiles.stageName]: identityFiles.run,
  [issuing.stageName]: issuing.run,
  [financialConnections.stageName]: financialConnections.run
};

function selectedStages(value) {
  if (!value || value === true || value === 'all') {
    return Object.keys(STAGES);
  }

  return String(value)
    .split(',')
    .map((stage) => stage.trim())
    .filter(Boolean);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const stages = selectedStages(args.stage ?? args.stages);
  const unknownStages = stages.filter((stage) => !STAGES[stage]);

  if (unknownStages.length > 0) {
    throw new Error(`Unknown stage(s): ${unknownStages.join(', ')}. Available: ${Object.keys(STAGES).join(', ')}`);
  }

  const context = {
    runId: args['run-id'] || runId(),
    count: positiveInteger(args.count, process.env.STAGED_COUNT ?? 1, 'count'),
    currency: args.currency || process.env.STAGED_CURRENCY || process.env.ALL_TYPES_CURRENCY || 'usd',
    topupSource: process.env.STRIPE_TOPUP_SOURCE,
    payoutDestination: process.env.STRIPE_PAYOUT_DESTINATION || 'btok_us',
    connectedAccount: process.env.STRIPE_CONNECTED_ACCOUNT
  };

  const stripe = createStripe();
  const totals = [];

  console.log(`Staged seed run_id=${context.runId} count=${context.count} currency=${context.currency}`);
  console.log(`Stages: ${stages.join(', ')}`);
  console.log('');

  for (const stage of stages) {
    console.log(`== Stage: ${stage} ==`);
    const summary = await STAGES[stage](stripe, context);
    totals.push(summary);
    console.log(`Stage ${stage}: created=${summary.created.length}, skipped=${summary.skipped.length}`);
    console.log('');
  }

  console.log('Done.');
  for (const summary of totals) {
    console.log(`${summary.stage}: created=${summary.created.length}, skipped=${summary.skipped.length}`);
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

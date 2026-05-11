import { Readable } from 'node:stream';
import {
  attempt,
  createSummary,
  metadata,
  scopedCompanyName,
  scopedCustomerName
} from './shared.mjs';

export const stageName = 'identity-files';

function textUpload(sequence) {
  const transparentPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';
  const stream = Readable.from(Buffer.from(transparentPng, 'base64'));
  stream.path = `sandbox-evidence-${sequence}.png`;
  return stream;
}

export async function run(stripe, baseContext) {
  const context = { ...baseContext, stage: stageName };
  const summary = createSummary(stageName);

  for (let index = 0; index < context.count; index += 1) {
    const sequence = index + 1;
    console.log(`  round ${sequence}/${context.count}`);

    const verificationSession = await attempt(summary, `identity.verification_session.${sequence}`, () => stripe.identity.verificationSessions.create({
      type: 'document',
      metadata: metadata(context, 'verification_sessions', sequence, {
        applicant: scopedCustomerName(context, 'verification_sessions', sequence),
        company: scopedCompanyName(context, 'verification_sessions', sequence)
      }),
      options: {
        document: {
          require_id_number: true,
          require_matching_selfie: true
        }
      },
      return_url: 'https://example.com/identity/return'
    }));

    if (verificationSession) {
      await attempt(summary, `identity.verification_session.retrieve.${sequence}`, () => stripe.identity.verificationSessions.retrieve(verificationSession.id));
    }

    await attempt(summary, `identity.verification_reports.list.${sequence}`, async () => {
      const reports = await stripe.identity.verificationReports.list({ limit: 3 });
      return {
        id: reports.data[0]?.id ?? 'no_verification_reports_available_yet',
        object: 'identity.verification_report.list'
      };
    });

    const file = await attempt(summary, `file.upload.${sequence}`, () => stripe.files.create({
      file: {
        data: textUpload(sequence),
        name: `sandbox-evidence-${sequence}.png`,
        type: 'image/png'
      },
      purpose: 'dispute_evidence',
      file_link_data: {
        create: true,
        metadata: metadata(context, 'auto_file_links', sequence)
      }
    }));

    if (file) {
      await attempt(summary, `file_link.${sequence}`, () => stripe.fileLinks.create({
        file: file.id,
        expires_at: Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60,
        metadata: metadata(context, 'file_links', sequence)
      }));
    }
  }

  return summary;
}

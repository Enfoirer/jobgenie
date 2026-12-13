// Operator-only, read-only review of the configured database. No application
// endpoint or role promotion is added. Private comments never go to stdout.
import mongoose from 'mongoose';
import { writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import User from '../lib/models/User.js';
import { normalizeEmail } from '../lib/auth/validation.js';
import { requireAdmin, listFeedback } from '../lib/admin/feedback.js';
import { createErrorReviewHandler } from '../lib/admin/errors.js';

const [rawEmail, flag, destination, ...extra] = process.argv.slice(2);
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
try {
  if (!rawEmail || extra.length || (flag && (flag !== '--output' || !destination)) || !process.env.MONGODB_URI) throw new Error('Invalid setup');
  const email = normalizeEmail(rawEmail);
  let output;
  if (destination) {
    output = resolve(destination);
    // Resolve parent symlinks before enforcing the boundary. The destination
    // must be new, outside the repository, with a pre-existing parent folder.
    const { realpath } = await import('node:fs/promises');
    const parent = await realpath(dirname(output));
    const { basename } = await import('node:path');
    output = resolve(parent, basename(output));
    const within = relative(repo, output);
    if (!within || (!within.startsWith('..' + '/') && !isAbsolute(within))) throw new Error('Private output required');
  }
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000, autoIndex: false, autoCreate: false });
  const account = await User.findOne({ email }).select('_id').lean();
  await requireAdmin(account?._id);
  const feedback = await listFeedback(new URLSearchParams());
  const response = await createErrorReviewHandler({ authenticate: async () => account._id, connect: async () => {} })(new Request('https://operator.invalid/api/admin/errors'));
  if (!response.ok) throw new Error('Review failed');
  const errors = await response.json();
  if (output) await writeFile(output, JSON.stringify({ reviewedAt: new Date().toISOString(), feedback, errors }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ administratorVerified: true, feedbackTotal: feedback.total, feedbackRows: feedback.items.length,
    activeErrorRows: errors.items.length, moreFeedback: Boolean(feedback.nextCursor), moreErrors: Boolean(errors.nextCursor), privateReportSaved: Boolean(output) }));
} catch {
  console.error('Review unavailable. Check the existing administrator, database configuration and optional new output path outside the repository.');
  process.exitCode = 1;
} finally { await mongoose.disconnect(); }

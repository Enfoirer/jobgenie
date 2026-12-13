import assert from 'node:assert/strict';
import { before, after, beforeEach, test } from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, stat, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import User from '../lib/models/User.js';
import ProductFeedback from '../lib/models/ProductFeedback.js';
import ErrorIncident from '../lib/models/ErrorIncident.js';

const execute = promisify(execFile);
let replica, uri, directory, member;
async function command(script, args, env = {}) {
  try { return { ...(await execute(process.execPath, [script, ...args], { env: { ...process.env, MONGODB_URI: uri, ...env } })), code: 0 }; }
  catch (error) { return { stdout: error.stdout, stderr: error.stderr, code: error.code }; }
}
before(async () => {
  process.env.MONGOMS_DOWNLOAD_DIR ||= '/private/tmp/jobgenie-mongodb-binaries';
  replica = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  uri = replica.getUri(); await mongoose.connect(uri);
  await Promise.all([User.init(), ProductFeedback.init(), ErrorIncident.init()]);
  directory = await mkdtemp(join(tmpdir(), 'jobgenie-pilot-'));
});
after(async () => { await mongoose.disconnect(); await replica?.stop(); if (directory) await rm(directory, { recursive: true, force: true }); });
beforeEach(async () => {
  await Promise.all([User.deleteMany({}), ProductFeedback.deleteMany({}), ErrorIncident.deleteMany({})]);
  member = await User.create({ email: 'pilot@example.test', password: 'private-password', name: 'Pilot', authVersion: 7 });
});
test('grant, status and revoke target the exact normalized existing account and preserve unrelated fields', async () => {
  const foreign = await User.create({ email: 'other@example.test', password: 'other-private-password' });
  let result = await command('scripts/manage-admin.mjs', ['status', member.email]);
  assert.equal(result.code, 0); assert.match(result.stdout, /disabled/);
  result = await command('scripts/manage-admin.mjs', ['grant', ' PILOT@EXAMPLE.TEST ']);
  assert.equal(result.code, 0); assert.match(result.stdout, /enabled/);
  assert.equal((await User.findById(member._id)).authVersion, 7);
  assert.equal((await User.findById(member._id)).password, 'private-password');
  assert.equal((await User.findById(foreign._id)).role, 'user');
  result = await command('scripts/manage-admin.mjs', ['status', member.email]);
  assert.match(result.stdout, /enabled/);
  result = await command('scripts/manage-admin.mjs', ['revoke', member.email]);
  assert.equal(result.code, 0); assert.match(result.stdout, /disabled/);
});
test('missing accounts, malformed input, extra arguments and missing configuration fail without creating users or exposing secrets', async () => {
  for (const args of [['grant', 'absent@example.test'], ['grant', 'invalid'], ['grant', member.email, 'unexpected'], ['reset', member.email]]) {
    const result = await command('scripts/manage-admin.mjs', args);
    assert.equal(result.code, 1); assert(!result.stderr.includes(uri));
  }
  const result = await command('scripts/manage-admin.mjs', ['status', member.email], { MONGODB_URI: '' });
  assert.equal(result.code, 1); assert.equal(await User.countDocuments(), 1);
});
test('review denies ordinary, missing and revoked administrators', async () => {
  for (const email of [member.email, 'absent@example.test']) {
    const result = await command('scripts/review-pilot.mjs', [email]);
    assert.equal(result.code, 1); assert(!result.stdout.includes('administratorVerified'));
  }
  await User.updateOne({ _id: member._id }, { $set: { role: 'admin' } });
  assert.equal((await command('scripts/review-pilot.mjs', [member.email])).code, 0);
  await User.updateOne({ _id: member._id }, { $set: { role: 'user' } });
  assert.equal((await command('scripts/review-pilot.mjs', [member.email])).code, 1);
});
test('review saves a bounded private report without leaking comments, account IDs or credentials to stdout', async () => {
  await User.updateOne({ _id: member._id }, { $set: { role: 'admin' } });
  await ProductFeedback.create({ _id: 'pilot:feedback', userId: member._id, campaign: 'pilot', overall: 2, recommendation: 3,
    comment: 'Private pilot comment', source: 'manual', platform: 'web', appVersion: '0.1.0', createdAt: new Date() });
  await ErrorIncident.create({ _id: 'JG-00000000-0000-4000-8000-000000000001', dedupeKey: 'private-grouping-key', platform: 'web',
    kind: 'network_error', route: '/api/jobs', count: 2, createdAt: new Date(), lastSeenAt: new Date(), expiresAt: new Date(Date.now() + 86400000) });
  await ErrorIncident.create({ _id: 'JG-00000000-0000-4000-8000-000000000002', dedupeKey: 'expired-key', platform: 'web',
    createdAt: new Date(), expiresAt: new Date(Date.now() - 1000) });
  const file = join(directory, 'review.json');
  const result = await command('scripts/review-pilot.mjs', [member.email, '--output', file]);
  assert.equal(result.code, 0);
  assert.equal(JSON.parse(result.stdout).feedbackTotal, 1); assert.equal(JSON.parse(result.stdout).activeErrorRows, 1);
  for (const secret of ['Private pilot comment', 'private-password', member._id.toString(), uri]) assert(!result.stdout.includes(secret));
  const report = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(report.feedback.items[0].comment, 'Private pilot comment');
  assert.equal(report.errors.items[0].count, 2);
  assert.equal(report.errors.items[0].dedupeKey, undefined); assert.equal(report.feedback.items[0].userId, undefined);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  const again = await command('scripts/review-pilot.mjs', [member.email, '--output', file]);
  assert.equal(again.code, 1); assert.equal(JSON.parse(await readFile(file, 'utf8')).feedback.total, 1);
  assert.equal(await ProductFeedback.countDocuments(), 1);
});
test('private report paths inside the repository or reached by a parent symlink are refused', async () => {
  const link = join(directory, 'repo-link'); await symlink(process.cwd(), link);
  for (const destination of [join(process.cwd(), 'pilot-private-test.json'), join(link, 'pilot-private-test.json')]) {
    const result = await command('scripts/review-pilot.mjs', [member.email, '--output', destination]);
    assert.equal(result.code, 1); await assert.rejects(stat(destination), { code: 'ENOENT' });
  }
});

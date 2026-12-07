import assert from 'node:assert/strict';
import { before, after, beforeEach, test } from 'node:test';
import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import User from '../lib/models/User.js';
import FeedbackProfile from '../lib/models/FeedbackProfile.js';
import Job from '../lib/models/Job.js';
import UploadedFile from '../lib/models/UploadedFile.js';
import MailAccount from '../lib/models/MailAccount.js';
import ProcessedEmail from '../lib/models/ProcessedEmail.js';
import PushDevice from '../lib/models/PushDevice.js';
import PushDelivery from '../lib/models/PushDelivery.js';
import { accountDataModels, deleteAccount } from '../lib/account/deletion.js';
import { createAccountDeletionHandler, clearAccountCookies } from '../lib/account/routeHandler.js';
import { withUserMutation, createJob, addHistory } from '../lib/jobs/jobMutations.js';
import { createTask } from '../lib/tasks/tasks.js';
import { feedbackAction } from '../lib/feedback/feedback.js';
import { issueOAuthAttempt } from '../lib/oauth/state.js';
import { saveMailbox } from '../lib/oauth/routeHandler.js';
import { createUploadHandler } from '../lib/uploads/routeHandler.js';
import { syncMailAccounts } from '../lib/pipeline/mailSync.js';
import { registerDevice } from '../lib/push/devices.js';
import { runPushWorker } from '../lib/push/worker.js';
import { validAuthToken, startAuthToken } from '../lib/auth/session.js';
import { clearAccountStorage } from '../lib/account/browser.js';
import { pdf } from './fixtures/uploads.mjs';

let replica, owner, foreign, identity;
const models = [User, FeedbackProfile, ...accountDataModels];
const body = { password: 'deletion-fixture-password', confirmation: 'DELETE' };
const config = { environments: ['sandbox'], topic: 'com.enfoirer.jobgenie' };
const deviceBody = { installationKey: 'a'.repeat(64), sequence: 1, token: 'b'.repeat(64), environment: 'sandbox', locale: 'en' };
const origin = 'https://example.test';
const req = (data = body, headers = {}) => new Request(`${origin}/api/account`, { method: 'DELETE', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data) });
const handler = overrides => createAccountDeletionHandler({ authenticate: async () => identity, connect: async () => {}, limit: async () => true, ...overrides });
const gate = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const isStatus = status => error => error.status === status;
before(async () => {
  process.env.MONGOMS_DOWNLOAD_DIR ||= '/private/tmp/jobgenie-mongodb-binaries';
  replica = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await mongoose.connect(replica.getUri()); await Promise.all(models.map(model => model.init()));
});
after(async () => { await mongoose.disconnect(); await replica?.stop(); });
beforeEach(async () => {
  await Promise.all(models.map(model => model.deleteMany({})));
  owner = await User.create({ email: 'delete-owner@example.test', password: await bcrypt.hash(body.password, 4) });
  foreign = await User.create({ email: 'delete-foreign@example.test', password: await bcrypt.hash('foreign-password', 4) });
  identity = { userId: String(owner._id), sessionId: 'deletion-test-session', authVersion: 0, expires: new Date(Date.now() + 86400000).toISOString() };
});
async function assertEmpty() {
  for (const model of accountDataModels) assert.equal(await model.countDocuments({ userId: owner._id }), 0, model.modelName);
  assert.equal(await FeedbackProfile.countDocuments({ _id: owner._id }), 0);
  assert.equal(await User.countDocuments({ _id: owner._id }), 0);
}
test('atomic deletion removes every owned dataset and binary version while preserving all foreign records', async () => {
  for (const model of accountDataModels) for (const user of [owner, foreign]) {
    await model.collection.insertOne({ userId: user._id, jobId: user._id, accountId: user._id, messageId: 'cleanup-fixture', kind: 'resume', version: 1,
      name: 'synthetic fixture', fileData: Buffer.from('private-binary'), accessToken: 'fixture-token', raw: { bodyText: 'fixture mail' } });
  }
  for (const user of [owner, foreign]) await FeedbackProfile.collection.insertOne({ _id: user._id, fixture: true });
  const token = startAuthToken({}, { id: String(owner._id) });
  const before = await Promise.all(models.map(model => model.find(model === User || model === FeedbackProfile ? { _id: foreign._id } : { userId: foreign._id }).lean()));
  assert.deepEqual(await deleteAccount(identity, body), { deleted: true }); await assertEmpty();
  const after = await Promise.all(models.map(model => model.find(model === User || model === FeedbackProfile ? { _id: foreign._id } : { userId: foreign._id }).lean()));
  assert.deepEqual(after, before); assert.equal(validAuthToken(token, await User.findById(owner._id)), false);
  await assert.rejects(deleteAccount(identity, body), isStatus(401));
});
test('wrong password, missing/extraneous fields, nonexact phrase and forged ownership never delete data', async () => {
  for (const invalid of [{ ...body, confirmation: 'delete' }, { ...body, confirmation: ' DELETE' }, { confirmation: 'DELETE' }, { ...body, userId: foreign.id }, [], null]) {
    assert.equal((await handler()(req(invalid))).status, 400);
  }
  assert.equal((await handler()(req({ ...body, password: 'wrong-password' }))).status, 403);
  assert.equal(await User.countDocuments(), 2);
  await assert.rejects(deleteAccount({ ...identity, authVersion: 1 }, body), isStatus(401));
});
test('cleanup failure rolls back the user and earlier dataset deletions', async t => {
  const { job } = await createJob(owner._id, { company: 'Rollback fixture', position: 'Engineer' });
  t.mock.method(UploadedFile, 'deleteMany', () => { throw new Error('synthetic cleanup failure'); });
  const response = await handler()(req()); assert.equal(response.status, 503);
  assert(!JSON.stringify(await response.json()).includes('synthetic cleanup failure'));
  assert(await User.exists({ _id: owner._id })); assert(await Job.exists({ _id: job._id }));
});
test('password resets racing confirmation are rechecked inside the deletion transaction', async t => {
  const compare = bcrypt.compare.bind(bcrypt);
  t.mock.method(bcrypt, 'compare', async (...args) => { const result = await compare(...args); await User.updateOne({ _id: owner._id }, { $inc: { authVersion: 1 } }); return result; });
  await assert.rejects(deleteAccount(identity, body), isStatus(409)); assert(await User.exists({ _id: owner._id }));
});
test('route rejects unauthenticated, cross-origin, oversized and rate-limited requests before removal', async () => {
  let removes = 0; const remove = async () => { removes++; return { deleted: true }; };
  assert.equal((await handler({ authenticate: async () => null, remove })(req())).status, 401);
  assert.equal((await handler({ remove })(req(body, { Origin: 'https://foreign.test' }))).status, 403);
  assert.equal((await handler({ remove })(req(body, { 'Content-Type': 'text/plain' }))).status, 415);
  assert.equal((await handler({ remove })(req({ ...body, padding: 'x'.repeat(2200) }))).status, 413);
  const rate = await handler({ remove, limit: async () => false })(req());
  assert.equal(rate.status, 429); assert.equal(rate.headers.get('retry-after'), '900'); assert.equal(removes, 0);
});
test('successful response expires base and chunked session/OAuth cookies without cache storage', async () => {
  const request = req(body, { cookie: '__Secure-next-auth.session-token.0=fixture; __Secure-next-auth.session-token.1=fixture; unrelated=kept' });
  const response = await handler()(request); assert.equal(response.status, 200); assert.deepEqual(await response.json(), { deleted: true });
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  for (const name of ['__Secure-next-auth.session-token.0', '__Secure-next-auth.session-token.1', '__Host-jobgenie-oauth-google']) assert(response.headers.get('set-cookie').includes(name + '='));
  assert(clearAccountCookies(request).every(cookie => cookie.includes('Max-Age=0')));
  assert(!response.headers.get('set-cookie').includes('unrelated')); await assertEmpty();
});
test('a mutation holding the owner lock commits before deletion and is included in cleanup', async () => {
  const started = gate(), release = gate();
  const writing = withUserMutation(owner._id, async session => { started.resolve(); await release.promise; await Job.create([{ userId: owner._id, company: 'Concurrent fixture', position: 'Engineer' }], { session }); });
  await started.promise; const removing = deleteAccount(identity, body); release.resolve();
  await Promise.all([writing, removing]); await assertEmpty();
});
test('stale jobs, tasks, feedback, OAuth starts/bindings and push registrations cannot recreate account data', async () => {
  await deleteAccount(identity, body);
  for (const write of [
    () => createJob(owner._id, { company: 'Late fixture', position: 'Engineer' }),
    () => createTask(owner._id, { jobId: new mongoose.Types.ObjectId().toString(), title: 'Late', requestId: '11111111-1111-4111-8111-111111111111' }),
    () => feedbackAction(owner._id, { action: 'visit' }),
    () => issueOAuthAttempt(identity, 'google'),
    () => saveMailbox(owner._id, { provider: 'gmail', emailAddress: owner.email, accessToken: 'fixture' }),
    () => registerDevice(identity, deviceBody, config),
  ]) await assert.rejects(write(), isStatus(404));
  await assertEmpty();
});
test('an already authenticated upload whose body finishes after deletion cannot store bytes', async () => {
  const form = new FormData(); form.append('file', new File([pdf], 'fixture.pdf', { type: 'application/pdf' }));
  const template = new Request(`${origin}/api/uploads`, { method: 'POST', body: form }); const bytes = await template.arrayBuffer();
  const started = gate(); let controller;
  const request = new Request(`${origin}/api/uploads`, { method: 'POST', headers: template.headers, duplex: 'half', body: new ReadableStream({ start(value) { controller = value; } }) });
  const uploading = createUploadHandler({ action: 'create', connect: async () => {}, authenticate: async () => { started.resolve(); return owner.id; } })(request);
  await started.promise; await deleteAccount(identity, body); controller.enqueue(new Uint8Array(bytes)); controller.close();
  assert.equal((await uploading).status, 404); await assertEmpty();
});
test('a provider fetch finishing after deletion cannot ingest emails or advance a deleted mailbox', async () => {
  const account = await MailAccount.create({ provider: 'gmail', emailAddress: owner.email, accessToken: 'fixture', userId: owner._id });
  const started = gate(), release = gate();
  const syncing = syncMailAccounts([account], { fetchers: { gmail: async () => { started.resolve(); await release.promise; return { messages: [{ id: 'late', subject: 'fixture' }], cursor: {} }; } } });
  await started.promise; await deleteAccount(identity, body); release.resolve();
  const result = await syncing; assert.equal(result.stored, 0); assert(result.errors.some(error => error.stage === 'ingest')); await assertEmpty();
});
test('an AI result finishing after deletion cannot create pending items, applications or history', async () => {
  const account = await MailAccount.create({ provider: 'gmail', emailAddress: owner.email, accessToken: 'fixture', userId: owner._id });
  const started = gate(), release = gate();
  const syncing = syncMailAccounts([account], { fetchers: { gmail: async () => ({ messages: [{ id: 'claimed', subject: 'fixture', receivedAt: new Date().toISOString() }], cursor: {} }) },
    parseEmail: async () => { started.resolve(); await release.promise; return { shouldCreate: true, parsed: { company: 'Late', position: 'Engineer', eventType: 'submission', confidence: 0.9 } }; } });
  await started.promise; assert.equal(await ProcessedEmail.countDocuments(), 1); await deleteAccount(identity, body); release.resolve();
  await syncing; await assertEmpty();
});
test('an in-flight push outcome after deletion cannot recreate deliveries or device credentials', async () => {
  const { job } = await createJob(owner._id, { company: 'Push fixture', position: 'Engineer' });
  await addHistory(owner._id, job._id, { status: 'interviewing', scheduledTime: new Date(Date.now() + 30 * 60000).toISOString() });
  await registerDevice(identity, deviceBody, config);
  let sent = false;
  const result = await runPushWorker({ config, send: async () => { sent = true; assert.equal(await PushDelivery.countDocuments(), 1); await deleteAccount(identity, body); return { status: 'sent' }; } });
  assert(sent); assert.equal(result.cancelled, 1); assert.equal(await PushDevice.countDocuments(), 0); await assertEmpty();
});
test('browser preference cleanup removes only the deleted account keys', () => {
  const rows = new Map([['jobgenie:web-onboarding:v1:owner', 'skipped'], ['jobgenie.feedback.web.owner.ios-product-v1', '{}'], ['jobgenie.feedback.web.owner.ios-product-v1.session', '{}'], ['jobgenie:web-onboarding:v1:foreign', 'completed'], ['unrelated', 'keep']]);
  const storage = { get length() { return rows.size; }, key: i => [...rows.keys()][i], removeItem: key => rows.delete(key) };
  clearAccountStorage(storage, 'owner'); assert.deepEqual([...rows.keys()], ['jobgenie:web-onboarding:v1:foreign', 'unrelated']);
});
test('registering the same email creates a fresh identity that old sessions and requests cannot affect', async () => {
  const old = startAuthToken({}, { id: owner.id });
  await deleteAccount(identity, body);
  const replacement = await User.create({ email: owner.email, password: await bcrypt.hash('new-fixture-password', 4) });
  assert.notEqual(replacement.id, owner.id); assert.equal(validAuthToken(old, await User.findById(old.id)), false);
  await assert.rejects(createJob(owner._id, { company: 'Stale', position: 'Engineer' }), isStatus(404));
  assert.equal(await Job.countDocuments({ userId: replacement._id }), 0); assert(await User.exists({ _id: replacement._id }));
});

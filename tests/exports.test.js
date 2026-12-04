import assert from 'node:assert/strict';
import { before, after, beforeEach, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import User from '../lib/models/User.js';
import Job from '../lib/models/Job.js';
import StatusHistory from '../lib/models/StatusHistory.js';
import FollowUpTask from '../lib/models/FollowUpTask.js';
import { createJob, addHistory, archiveJob } from '../lib/jobs/jobMutations.js';
import { createTask, changeTask } from '../lib/tasks/tasks.js';
import { csvCell, csvBuilder, dateFormatter, exportOptions, MAX_EXPORT_BYTES, MAX_EXPORT_ROWS, COLUMNS } from '../lib/exports/csv.js';
import { exportData } from '../lib/exports/exportData.js';
import { createExportHandler } from '../lib/exports/routeHandler.js';
import { readCSV } from './fixtures/csv.mjs';
let replica, owner, other, job, archived, foreign;
const models = [User, Job, StatusHistory, FollowUpTask];
before(async () => { process.env.MONGOMS_DOWNLOAD_DIR ||= '/private/tmp/jobgenie-mongodb-binaries'; replica = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } }); await mongoose.connect(replica.getUri()); await Promise.all(models.map(model => model.init())); });
after(async () => { await mongoose.disconnect(); await replica?.stop(); });
beforeEach(async () => {
  await Promise.all(models.map(model => model.deleteMany({})));
  owner = await User.create({ email: 'export-owner@example.test', password: 'private-password' }); other = await User.create({ email: 'export-other@example.test', password: 'other-password' });
  ({ job } = await createJob(owner._id, { company: '中文公司 🧑🏽‍💻', position: 'Engineer', notes: 'Comma, quote "quoted"\r\n第二行', dateApplied: '2026-12-03T16:00:00.123Z' }));
  ({ job: archived } = await createJob(owner._id, { company: 'Archived', position: 'Designer' })); await archiveJob(owner._id, archived._id, true);
  ({ job: foreign } = await createJob(other._id, { company: 'Foreign secret', position: 'Private' }));
});
const options = (kind, rest = {}) => ({ kind, timeZone: 'Asia/Shanghai', jobId: null, ...rest });
const load = (kind, rest) => exportData(owner._id, options(kind, rest));
const records = result => { const [header, ...rows] = readCSV(result.data); return rows.map(row => Object.fromEntries(header.map((key, i) => [key, row[i]]))); };
const status = code => error => error.status === code;

test('quoted UTF-8 BOM files round-trip Chinese, emoji, commas, quotes and embedded CRLF', async () => {
  const result = await load('applications'), rows = records(result), row = rows.find(value => value.company.startsWith('中文'));
  assert.equal(result.count, 2); assert.equal(row.company, job.company); assert.equal(row.notes, job.notes);
  assert.equal(row.application_id, `\t${job._id}`); assert.equal(row.date_applied_utc, '2026-12-03T16:00:00.123Z');
  assert.equal(row.date_applied_local, '2026-12-04 00:00:00.123 +08:00'); assert.equal(row.export_time_zone, 'Asia/Shanghai');
  assert.equal(rows.some(row => row.company === 'Archived'), true);
});
test('formula-like text is protected after whitespace/control prefixes and CSV separators cannot escape cells', () => {
  const attacks = ['=1+1', '+SUM(A1)', '-1+1', '@SUM(A1)', ' \t=1+1', '\uFEFF\u200b=1', '\u0000=1', '＝1', '＋1', '－1', '＠A1', '\tplain', '\rplain', '\nplain'];
  for (const input of attacks) {
    const csv = Buffer.from('\uFEFF"value"\r\n' + csvCell(input) + '\r\n'); assert.equal(readCSV(csv)[1][0], '\t' + input);
  }
  const injection = 'plain",=HYPERLINK("bad")\r\n@SUM(1),"';
  const csv = Buffer.from('\uFEFF"value"\r\n' + csvCell(injection) + '\r\n'); assert.equal(readCSV(csv)[1][0], injection); assert.equal(readCSV(csv).length, 2);
  assert.equal(csvCell('normal'), '"normal"'); assert.equal(csvCell('000123'), '"\t000123"');
});
test('DST transitions and repeated local hours retain the correct offset and UTC identity', () => {
  const format = dateFormatter('America/New_York');
  assert.equal(format('2026-03-08T06:59:59.999Z')[1], '2026-03-08 01:59:59.999 -05:00');
  assert.equal(format('2026-03-08T07:00:00Z')[1], '2026-03-08 03:00:00.000 -04:00');
  assert.equal(format('2026-11-01T05:30:00Z')[1], '2026-11-01 01:30:00.000 -04:00');
  assert.equal(format('2026-11-01T06:30:00Z')[1], '2026-11-01 01:30:00.000 -05:00');
  assert.deepEqual(format(null), ['', '']); assert.deepEqual(format('invalid'), ['', '']); assert.equal(dateFormatter('UTC')('2026-01-01T00:00:00Z')[1], '2026-01-01 00:00:00.000 +00:00');
});
test('all export kinds reject foreign scope and exclude mismatched and orphaned parents', async () => {
  const missing = new mongoose.Types.ObjectId();
  await StatusHistory.create([{ userId: owner._id, jobId: foreign._id, status: 'offer', notes: 'Mismatched secret' }, { userId: owner._id, jobId: missing, status: 'offer', notes: 'Orphan secret' }]);
  await FollowUpTask.create([{ userId: owner._id, jobId: foreign._id, title: 'Mismatched secret', requestId: randomUUID(), creationHash: 'fixture' }, { userId: owner._id, jobId: missing, title: 'Orphan secret', requestId: randomUUID(), creationHash: 'fixture' }]);
  for (const kind of ['applications', 'history', 'tasks']) {
    await assert.rejects(load(kind, { jobId: String(foreign._id) }), status(404)); await assert.rejects(load(kind, { jobId: String(missing) }), status(404));
    assert.equal((await load(kind)).data.toString().includes('secret'), false);
  }
});
test('history exports retain historical-only decisions and source dates but exclude deleted history and private mailbox metadata', async () => {
  const { statusHistory } = await addHistory(owner._id, job._id, { status: 'interviewing', notes: '=HYPERLINK("fixture")', scheduledTime: '2026-12-04T02:00:00Z' });
  await StatusHistory.updateOne({ _id: statusHistory._id }, { $set: { statusApplied: false, sourceEmailKey: 'private-source-key', source: { provider: 'gmail', eventType: 'interview', receivedAt: '2026-12-03T16:00:00Z', subject: 'private-email-subject', from: 'private-email-address', messageId: 'private-message-id' } } });
  await StatusHistory.create({ userId: owner._id, jobId: job._id, status: 'rejected', deletedAt: new Date(), notes: 'Deleted secret' });
  const result = await load('history', { jobId: String(job._id) }), rows = records(result);
  assert.equal(rows.length, 2); const row = rows.find(row => row.status === 'interviewing');
  assert.equal(row.affects_current_status, 'false'); assert.equal(row.notes, '\t=HYPERLINK("fixture")'); assert.equal(row.source_provider, 'gmail');
  for (const text of ['Deleted secret', 'private-source-key', 'private-email-subject', 'private-email-address', 'private-message-id', 'private-password', 'export-owner']) assert.equal(result.data.toString().includes(text), false);
});
test('task exports include completed and archived work but exclude tombstones and internal retry state', async () => {
  const create = jobId => createTask(owner._id, { jobId: String(jobId), title: '跟进 HR', notes: '@SUM(1)', dueAt: null, requestId: randomUUID() });
  const { task } = await create(job._id); await changeTask(owner._id, task._id, { completed: true, version: 0 }); await create(archived._id);
  const { task: deleted } = await create(job._id); await changeTask(owner._id, deleted._id, { version: 0 }, true);
  const result = await load('tasks'), rows = records(result); assert.equal(rows.length, 2); assert.equal(rows.filter(row => row.completed === 'true').length, 1);
  assert.equal(rows.every(row => row.deadline_utc === '' && row.notes === '\t@SUM(1)'), true);
  const header = readCSV(result.data)[0]; for (const field of ['userId', 'requestId', 'creationHash', 'reminderRevision', 'reminderState']) assert.equal(header.includes(field), false);
});
test('empty datasets return a BOM and headings without fabricated records', async () => {
  await Promise.all([Job, StatusHistory, FollowUpTask].map(model => model.deleteMany({ userId: owner._id })));
  for (const kind of ['applications', 'history', 'tasks']) { const result = await load(kind); assert.equal(result.count, 0); assert.equal(readCSV(result.data).length, 1); assert.equal(readCSV(result.data)[0].length, COLUMNS[kind].length + 1); }
});
test('export reads do not mutate application, history, task or mail-event state', async () => {
  const before = await Promise.all(models.map(model => model.find().sort({ _id: 1 }).lean()));
  for (const kind of ['applications', 'history', 'tasks']) await load(kind);
  assert.deepEqual(await Promise.all(models.map(model => model.find().sort({ _id: 1 }).lean())), before);
});
test('size and row caps fail explicitly rather than produce truncated CSV files', async () => {
  const tiny = csvBuilder('applications', 'UTC', { maxRows: 1 }); tiny.append({ _id: 'a' }); assert.throws(() => tiny.append({ _id: 'b' }), status(413));
  await Job.updateOne({ _id: job._id }, { $set: { notes: 'x'.repeat(MAX_EXPORT_BYTES) } }); await assert.rejects(load('applications'), status(413));
});
test('large account row counts can be reduced to one owned application', async () => {
  await Job.insertMany(Array.from({ length: MAX_EXPORT_ROWS }, (_, i) => ({ userId: owner._id, company: 'Bulk ' + i, position: 'Engineer' })));
  await assert.rejects(load('applications'), status(413)); assert.equal((await load('applications', { jobId: String(job._id) })).count, 1);
});
test('options enforce a known kind, time zone and owned scope without query injection', () => {
  for (const query of ['kind=unknown', 'kind=applications&timeZone=invalid', 'kind=history&userId=other', 'kind=tasks&jobId[$ne]=x', 'kind=tasks&kind=history', 'kind=tasks&jobId=bad']) assert.throws(() => exportOptions(new URLSearchParams(query)));
  assert.deepEqual(exportOptions(new URLSearchParams('kind=history')), { kind: 'history', timeZone: 'UTC', jobId: null });
});
test('route authenticates first, protects downloads, validates methods/origin and bounds errors and rate', async () => {
  let connects = 0; const handler = (userId = owner._id, rest = {}) => createExportHandler({ authenticate: async () => userId, connect: async () => { connects++; }, limit: async () => true, ...rest });
  const request = (query = 'kind=applications', method = 'GET', headers = {}) => new Request(`https://example.test/api/exports?${query}`, { method, headers });
  assert.equal((await handler(null)(request())).status, 401); assert.equal(connects, 0);
  assert.equal((await handler()(request('kind=history', 'POST'))).status, 405); assert.equal((await handler()(request('kind=history', 'GET', { origin: 'https://evil.test' }))).status, 403);
  assert.equal((await handler()(request('kind=history', 'GET', { 'sec-fetch-site': 'cross-site' }))).status, 403);
  const limited = await handler(owner._id, { limit: async () => false })(request()); assert.equal(limited.status, 429); assert.equal(limited.headers.get('retry-after'), '60');
  const response = await handler()(request()); assert.equal(response.status, 200); assert.equal(response.headers.get('content-type'), 'text/csv; charset=utf-8');
  assert.equal(response.headers.get('cache-control'), 'private, no-store'); assert.equal(response.headers.get('x-content-type-options'), 'nosniff'); assert.match(response.headers.get('content-disposition'), /^attachment; filename="jobgenie-applications-[\dTZ]+\.csv"$/);
  const bytes = Buffer.from(await response.arrayBuffer()); assert.equal(Number(response.headers.get('content-length')), bytes.length); assert.equal(Number(response.headers.get('x-export-row-count')), 2);
  const failed = await handler(owner._id, { load: async () => { throw new Error('password token mail body'); } })(request()); assert.equal(failed.status, 503); assert.equal((await failed.text()).includes('password'), false); assert.equal(failed.headers.has('content-disposition'), false);
});

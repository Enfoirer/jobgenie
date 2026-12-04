import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import Job from '../lib/models/Job.js';
import FollowUpTask from '../lib/models/FollowUpTask.js';
import { createJob, archiveJob, addHistory } from '../lib/jobs/jobMutations.js';
import { createTask, changeTask } from '../lib/tasks/tasks.js';
import { readCSV } from '../tests/fixtures/csv.mjs';

export async function verifyExports({ user, job, foreignJob, send, evaluate, wait, click, fill, base }) {
  await Job.updateOne({ _id: job._id }, { $set: { company: '中文公司 🧑🏽‍💻', position: '=1+1', notes: 'Comma, "quote"\r\n第二行', dateApplied: new Date('2026-12-03T16:00:00.123Z') } });
  const { job: archived } = await createJob(user._id, { company: 'Archived export fixture', position: 'Designer' }); await archiveJob(user._id, archived._id, true);
  await addHistory(user._id, job._id, { status: 'interviewing', notes: '+SUM(1)', scheduledTime: '2026-11-01T06:30:00Z' });
  const { task } = await createTask(user._id, { jobId: String(job._id), title: '@SUM(1)', notes: '联系 HR', requestId: crypto.randomUUID() });
  await changeTask(user._id, task._id, { completed: true, version: 0 });
  const downloads = await mkdtemp(join(tmpdir(), 'jobgenie-export-downloads-'));
  await mkdir('/private/tmp/jobgenie-exports-captures', { recursive: true });
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
  await send('Page.navigate', { url: `${base}/dashboard/export` });
  await wait('!!document.querySelector("[data-export-page]") && !document.body.textContent.includes("Loading application choices...")', 'export page ready');
  assert.equal(await evaluate("document.querySelector('[name=exportZone]').value"), await evaluate("Intl.DateTimeFormat().resolvedOptions().timeZone"));
  const downloaded = {};
  for (const kind of ['applications', 'history', 'tasks']) {
    await evaluate(`document.querySelector('[data-export-kind="${kind}"]').click()`);
    await wait('!!document.querySelector("[role=status]") && !document.querySelector("[data-export-kind]").disabled', 'download started');
    let name;
    for (let i = 0; i < 150; i++) {
      name = (await readdir(downloads)).find(name => name.startsWith(`jobgenie-${kind}-`) && name.endsWith('.csv')); if (name) break; await delay(100);
    }
    assert(name, 'CSV download missing'); const bytes = await readFile(join(downloads, name)); downloaded[kind] = { bytes, name, rows: readCSV(bytes) };
  }
  const applications = downloaded.applications.rows, [headers] = applications;
  const own = applications.slice(1).find(row => row[headers.indexOf('company')] === '中文公司 🧑🏽‍💻');
  assert(own); assert.equal(own[headers.indexOf('position')], '\t=1+1'); assert.equal(own[headers.indexOf('notes')], 'Comma, "quote"\r\n第二行');
  assert(applications.some(row => row.includes('Archived export fixture'))); assert.equal(downloaded.tasks.rows.length, 2);
  assert.equal(downloaded.applications.bytes.toString().includes('Private Other'), false);
  const statuses = await evaluate(`Promise.all(['applications','history','tasks'].map(kind=>fetch('/api/exports?kind='+kind+'&jobId=${foreignJob._id}').then(r=>r.status)))`);
  assert.deepEqual(statuses, [404,404,404]);
  await fill('[name=exportJob]', String(job._id)); await fill('[name=exportZone]', 'UTC');
  await evaluate("document.querySelector('[data-export-kind=applications]').click()");
  await wait("document.querySelector('[role=status]')?.textContent.includes('Download started')&&!document.querySelector('[data-export-kind]').disabled", 'scoped UTC export');
  await wait(`fetch('/api/exports?kind=applications&timeZone=UTC&jobId=${job._id}').then(async r=>r.ok && Number(r.headers.get('x-export-row-count'))===1)`, 'scoped count');
  const originalFiles = (await readdir(downloads)).filter(name => name.endsWith('.csv')).length;
  await evaluate("window.exportOriginalFetch=window.fetch;window.fetch=(url,options)=>String(url).startsWith('/api/exports')?Promise.resolve(new Response(JSON.stringify({error:'Fixture outage'}),{status:503,headers:{'Content-Type':'application/json'}})):window.exportOriginalFetch(url,options)");
  await evaluate("document.querySelector('[data-export-kind=tasks]').click()"); await wait('!!document.querySelector("[role=alert]")', 'download error visible');
  assert.equal((await readdir(downloads)).filter(name => name.endsWith('.csv')).length, originalFiles);
  await evaluate('window.fetch=window.exportOriginalFetch');
  await fill('[name=exportJob]', '');
  await evaluate("document.querySelector('[data-export-kind=tasks]').click()");
  await wait("!document.querySelector('[role=alert]') && !!document.querySelector('[role=status]') && !document.querySelector('[data-export-kind]').disabled", 'failed download retried successfully');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await evaluate("document.querySelector('[data-export-page]').scrollIntoView({block:'start'})");
  const desktop = await send('Page.captureScreenshot', { format: 'png' }); await writeFile('/private/tmp/jobgenie-exports-captures/export-desktop.png', Buffer.from(desktop.data, 'base64'));
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await wait('document.documentElement.scrollWidth <= 391', 'mobile width');
  const mobile = await send('Page.captureScreenshot', { format: 'png' }); await writeFile('/private/tmp/jobgenie-exports-captures/export-mobile.png', Buffer.from(mobile.data, 'base64'));
  await writeFile('/private/tmp/jobgenie-exports-downloads.json', JSON.stringify({ directory: downloads, files: Object.fromEntries(Object.entries(downloaded).map(([kind, value]) => [kind, value.name])) }, null, 2));
  await writeFile('/private/tmp/jobgenie-exports-captures/export-browser-example.json', JSON.stringify({ environment: 'isolated NextAuth, MongoDB and Chrome', kindsDownloaded: Object.keys(downloaded), rowCounts: Object.fromEntries(Object.entries(downloaded).map(([kind,value])=>[kind,value.rows.length-1])), chineseAndEmojiRoundTrip: true, commaQuoteAndNewlineRoundTrip: true, formulaValuesRemainText: true, includesArchivedAndCompleted: true, foreignScopeStatuses: statuses, scopedUTCCount: 1, failureDidNotDownloadJSON: true }, null, 2));
  assert.equal((await FollowUpTask.findById(task._id)).completedAt !== null, true);
  console.log('PASS real CSV downloads for all datasets, exact UTF-8/quotes/newlines, formula text, archived/completed records, foreign isolation, scoped UTC, failed-download recovery and desktop/mobile layouts.');
  await send('Browser.setDownloadBehavior', { behavior: 'default' });
}

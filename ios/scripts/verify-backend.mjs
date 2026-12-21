// Isolated native UI -> real NextAuth/Next.js -> disposable MongoDB acceptance.
// Run from the repository root after npm run build. No production credentials.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile, mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import UploadedFile from '../../lib/models/UploadedFile.js';
import FollowUpTask from '../../lib/models/FollowUpTask.js';
import { exportData } from '../../lib/exports/exportData.js';
import { readCSV } from '../../tests/fixtures/csv.mjs';
import { archiveJob } from '../../lib/jobs/jobMutations.js';
import { createTask, changeTask } from '../../lib/tasks/tasks.js';
import { listReminders } from '../../lib/reminders/reminders.js';
import User from '../../lib/models/User.js';
import Job from '../../lib/models/Job.js';
import JobDocument from '../../lib/models/JobDocument.js';
import StatusHistory from '../../lib/models/StatusHistory.js';
import MailAccount from '../../lib/models/MailAccount.js';
import ProcessedEmail from '../../lib/models/ProcessedEmail.js';
import PendingItem from '../../lib/models/PendingItem.js';
import FeedbackProfile from '../../lib/models/FeedbackProfile.js';
import ProductFeedback from '../../lib/models/ProductFeedback.js';
import { createJob, addHistory } from '../../lib/jobs/jobMutations.js';
import { verifySavedExports } from './verify-saved-exports.mjs';
import { verifyHistoryWeb } from './verify-history-web.mjs';
import { accountDataModels } from '../../lib/account/deletion.js';

const device = process.env.IOS_SIMULATOR_ID;
assert(device, 'Set IOS_SIMULATOR_ID from xcrun simctl list devices available.');
const derived = process.env.IOS_DERIVED_DATA || '/private/tmp/jobgenie-ios-build';
const env = { ...process.env, DEVELOPER_DIR: process.env.DEVELOPER_DIR || '/Applications/Xcode.app/Contents/Developer' };
const work = await mkdtemp(join(tmpdir(), 'jobgenie-ios-acceptance-'));
let replica, server, serverOutput = '';
async function run(command, args) {
  const child = spawn(command, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', data => { output += data; });
  const [code] = await once(child, 'exit');
  await writeFile(join(work, `${command.split('/').pop()}-${Date.now()}.log`), output);
  assert.equal(code, 0, output.slice(-12000));
}
try {
  await readFile('.next/BUILD_ID');
  await run('xcodebuild', ['-project', 'ios/JobGenie.xcodeproj', '-scheme', 'JobGenie', '-configuration', 'Debug', '-destination', `platform=iOS Simulator,id=${device}`, '-derivedDataPath', derived, 'build-for-testing']);
  process.env.MONGOMS_DOWNLOAD_DIR ||= '/private/tmp/jobgenie-mongodb-binaries';
  replica = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  const uri = replica.getUri();
  await mongoose.connect(uri);
  await Promise.all([User.init(), Job.init(), StatusHistory.init()]);
  const user = await User.create({ email: 'ios-acceptance@example.test', name: 'Native Tester', password: await bcrypt.hash('ios-local-test-password', 4) });
  const foreign = await User.create({ email: 'other-ios@example.test', password: 'not-a-login' });
  const { job: foreignJob } = await createJob(foreign._id, { company: 'Private Other User', position: 'Do not display' });
  const foreignHistory = await StatusHistory.findOne({ jobId: foreignJob._id });
  const socket = createServer(); socket.listen(0, '127.0.0.1'); await once(socket, 'listening');
  const port = socket.address().port; await new Promise(resolve => socket.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  const flags = process.allowedNodeEnvironmentFlags.has('--no-experimental-webstorage') ? ['--no-experimental-webstorage'] : [];
  server = spawn(process.execPath, [...flags, 'node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
    env: { ...process.env, MONGODB_URI: uri, NEXTAUTH_URL: base, NEXTAUTH_SECRET: 'disposable-native-test-secret', NEXT_TELEMETRY_DISABLED: '1', OPENAI_API_KEY: '', RESEND_API_KEY: '', PASSWORD_RESET_FROM: '', GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', OUTLOOK_CLIENT_ID: '', OUTLOOK_CLIENT_SECRET: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (const stream of [server.stdout, server.stderr]) stream.on('data', data => { serverOutput = (serverOutput + data).slice(-12000); });
  let ready = false;
  for (let i = 0; i < 120; i++) {
    try { ready = (await fetch(`${base}/login`, { signal: AbortSignal.timeout(1000) })).ok; } catch {}
    if (ready) break;
    await delay(500);
  }
  assert(ready, serverOutput);
  const products = join(derived, 'Build/Products');
  const files = (await readdir(products)).filter(file => file.endsWith('.xctestrun') && !file.startsWith('native-'));
  assert.equal(files.length, 1, 'Expected one generated test run');
  // Keep beside the original: __TESTROOT__ relative paths must still resolve.
  const runFile = join(products, `native-${Date.now()}.xctestrun`);
  await run('python3', ['-c', `import plistlib,sys
with open(sys.argv[1],'rb') as f: data=plistlib.load(f)
def visit(node):
 if isinstance(node,dict):
  if node.get('BlueprintName') in ['JobGenieUITests', 'JobGenieTests'] or any(name in str(node.get('TestBundlePath','')) for name in ['JobGenieUITests.xctest', 'JobGenieTests.xctest']):
   node.setdefault('EnvironmentVariables',{})['JOBGENIE_TEST_BASE_URL']=sys.argv[3]
  for value in node.values(): visit(value)
 elif isinstance(node,list):
  for value in node: visit(value)
visit(data)
with open(sys.argv[2],'wb') as f: plistlib.dump(data,f)
`, join(products, files[0]), runFile, base]);
  if (process.argv.includes('--tags-only')) {
    await User.updateOne({_id:user._id},{$set:{iosOnboarding:{outcome:'skipped',finishedAt:new Date()},webOnboarding:{outcome:'skipped',finishedAt:new Date()}}});
    const {job:tagged}=await createJob(user._id,{company:'Tagged Application',position:'Engineer',tags:['Referral'],pinned:true});
    await createJob(user._id,{company:'Untagged Application',position:'Designer'});
    const before=await StatusHistory.find({userId:user._id}).lean();
    await run('xcodebuild',['test-without-building','-xctestrun',runFile,'-destination',`platform=iOS Simulator,id=${device}`,'-parallel-testing-enabled','NO','-only-testing:JobGenieUITests/TagUITests/testNativeTagsEditFilterAndRelaunch','-resultBundlePath',join(work,'tags-native.xcresult')]);
    assert.deepEqual((await Job.findById(tagged._id)).tags.toObject(),['Remote','Priority']);
    await verifyHistoryWeb({base,jobID:String(tagged._id),foreignJobID:String(foreignJob._id),work,tags:true});
    await run('xcodebuild',['test-without-building','-xctestrun',runFile,'-destination',`platform=iOS Simulator,id=${device}`,'-parallel-testing-enabled','NO','-only-testing:JobGenieUITests/TagUITests/testWebTagsRefreshAndNativeClear','-resultBundlePath',join(work,'tags-web-to-native.xcresult')]);
    const result=await Job.findById(tagged._id);assert.deepEqual(result.tags.toObject(),[]);assert.equal(result.pinned,true);
    assert.deepEqual(await StatusHistory.find({userId:user._id}).lean(),before);
    assert.deepEqual((await Job.findById(foreignJob._id)).tags.toObject(),[]);
    await writeFile(join(work,'tags-native-example.json'),JSON.stringify({environment:'isolated iPhone simulator, Chrome, NextAuth and MongoDB',nativeEditAndPendingInput:true,filterAndRelaunch:true,nativeTagsVisibleOnWeb:true,webChineseTagVisibleOnNative:true,nativeClearAndRelaunch:true,pinAndHistoryPreserved:true,foreignWriteStatus:404},null,2));
    console.log('PASS native tag editing/filter/relaunch, web/native round trip, native clear, unchanged pin/history and owner isolation.');
  } else if (process.argv.includes('--pins-only')) {
    await User.updateOne({_id:user._id},{$set:{iosOnboarding:{outcome:'skipped',finishedAt:new Date()},webOnboarding:{outcome:'skipped',finishedAt:new Date()}}});
    const {job:alpha}=await createJob(user._id,{company:'Pin Alpha',position:'Engineer'});
    const {job:beta}=await createJob(user._id,{company:'Pin Beta',position:'Designer'});
    await Job.updateOne({_id:alpha._id},{$set:{createdAt:new Date('2026-01-01')}});
    await Job.updateOne({_id:beta._id},{$set:{createdAt:new Date('2026-01-02')}});
    const before=await StatusHistory.find({userId:user._id}).lean();
    await run('xcodebuild',['test-without-building','-xctestrun',runFile,'-destination',`platform=iOS Simulator,id=${device}`,'-parallel-testing-enabled','NO','-only-testing:JobGenieUITests/PinUITests/testNativePinAndRelaunch','-resultBundlePath',join(work,'pins-native.xcresult')]);
    assert.equal((await Job.findById(alpha._id)).pinned,true);
    await verifyHistoryWeb({base,jobID:String(alpha._id),foreignJobID:String(foreignJob._id),work,pins:true});
    assert.equal((await Job.findById(alpha._id)).pinned,false);
    await run('xcodebuild',['test-without-building','-xctestrun',runFile,'-destination',`platform=iOS Simulator,id=${device}`,'-parallel-testing-enabled','NO','-only-testing:JobGenieUITests/PinUITests/testWebUnpinAndNativeRepin','-resultBundlePath',join(work,'pins-web-to-native.xcresult')]);
    assert.equal((await Job.findById(alpha._id)).pinned,true);
    assert.equal((await Job.findById(foreignJob._id)).pinned,false);
    assert.deepEqual(await StatusHistory.find({userId:user._id}).lean(),before);
    await writeFile(join(work,'pins-native-example.json'),JSON.stringify({environment:'isolated iPhone simulator, Chrome, NextAuth and MongoDB',nativePinAndRelaunch:true,nativePinVisibleOnWeb:true,webUnpinVisibleOnNative:true,nativeRepin:true,signOutAndRelaunchClearSession:true,foreignRequestStatus:404,historyUnchanged:true},null,2));
    console.log('PASS native/web pin round trip, native relaunch, history preservation, owner isolation and signed-out relaunch.');
  } else if (process.argv.includes('--deletion-only')) {
    await Promise.all(accountDataModels.map(model=>model.init()));
    for (const model of accountDataModels) await model.collection.insertOne({userId:user._id,jobId:user._id,accountId:user._id,messageId:'native-cleanup-fixture',kind:'resume',version:1,company:'Native deletion fixture',position:'Engineer',status:'applied',dateApplied:new Date(),createdAt:new Date(),fileData:Buffer.from('synthetic private bytes'),accessToken:'synthetic-token'});
    await FeedbackProfile.collection.insertOne({_id:user._id,campaign:'ios-product-v1',firstSeenAt:new Date(),activeDays:[],invitations:[]});
    const foreignBefore=await Promise.all([User,...accountDataModels].map(model=>model.find(model===User?{_id:foreign._id}:{userId:foreign._id}).lean()));
    await run('xcodebuild',['test-without-building','-xctestrun',runFile,'-destination',`platform=iOS Simulator,id=${device}`,'-parallel-testing-enabled','NO','-only-testing:JobGenieUITests/AccountDeletionUITests/testRealAccountDeletionConfirmationFailureCleanupAndRelaunch','-resultBundlePath',join(work,'deletion-native.xcresult')]);
    assert.equal(await User.countDocuments({_id:user._id}),0);
    for(const model of accountDataModels) assert.equal(await model.countDocuments({userId:user._id}),0,model.modelName);
    assert.equal(await FeedbackProfile.countDocuments({_id:user._id}),0);
    const foreignAfter=await Promise.all([User,...accountDataModels].map(model=>model.find(model===User?{_id:foreign._id}:{userId:foreign._id}).lean()));assert.deepEqual(foreignAfter,foreignBefore);
    await writeFile(join(work,'native-deletion-example.json'),JSON.stringify({environment:'isolated NextAuth, MongoDB and iPhone',realNativeDeletion:true,explicitConfirmationAndCancel:true,incorrectPasswordRecovery:true,allOwnedCollectionsEmpty:true,binaryAttachmentsAndVersionsRemoved:true,foreignRecordsUnchanged:true,relaunchShowsLogin:true},null,2));
    console.log('PASS real native deletion, confirmation/cancel/password recovery, all-collection cleanup, foreign isolation and signed-out relaunch.');
  } else if (process.argv.includes('--exports-only')) {
    await FollowUpTask.init();
    const {job:nativeJob}=await createJob(user._id,{company:'Native Export Fixture 中文',position:'=1+1',notes:'Comma, "quote"\r\nNative notes',dateApplied:'2026-12-03T16:00:00.123Z'});
    const {job:archivedJob}=await createJob(user._id,{company:'Archived export fixture',position:'Engineer'});await archiveJob(user._id,archivedJob._id,true);
    const {task}=await createTask(user._id,{jobId:String(nativeJob._id),title:'@SUM(1)',notes:'Native export task',requestId:'12345678-1234-4123-8123-123456789abc'});await changeTask(user._id,task._id,{completed:true,version:0});
    const before=await Promise.all([Job,StatusHistory,FollowUpTask].map(model=>model.find({userId:user._id}).sort({_id:1}).lean()));
    await run('xcodebuild',['test-without-building','-xctestrun',runFile,'-destination',`platform=iOS Simulator,id=${device}`,'-parallel-testing-enabled','NO','-only-testing:JobGenieUITests/DataExportUITests/testRealCSVSaveScopeCancelAndLanguages','-resultBundlePath',join(work,'exports-native.xcresult')]);
    await verifyHistoryWeb({base,jobID:String(nativeJob._id),foreignJobID:String(foreignJob._id),work,exports:true});
    await verifySavedExports(work,device);
    const counts={};
    for(const kind of ['applications','history','tasks']) {
      const canonical=await exportData(user._id,{kind,timeZone:'UTC',jobId:null});const bytes=await readFile(join(work,`web-native-${kind}.csv`));
      assert.deepEqual(bytes,canonical.data);const rows=readCSV(bytes);counts[kind]=rows.length-1;
      assert.equal(bytes.toString().includes('Private Other User'),false);
    }
    assert.deepEqual(await Promise.all([Job,StatusHistory,FollowUpTask].map(model=>model.find({userId:user._id}).sort({_id:1}).lean())),before);
    await writeFile(join(work,'native-export-example.json'),JSON.stringify({environment:'isolated NextAuth, MongoDB, iPhone and Chrome',rowCounts:counts,allCSVKindsSavedToLocalFiles:true,scopeUTCAndCancel:true,englishAndChineseUI:true,nativeAndWebUseIdenticalCSV:true,exportsDoNotMutateBusinessRecords:true,foreignScopeRejected:true},null,2));
    console.log('PASS native CSV save for all datasets, scoped UTC export, cancel, bilingual UI and byte-identical web/server results with unchanged business records.');
  } else if (process.argv.includes('--tasks-only')) {
    await FollowUpTask.init();
    const {job:nativeJob}=await createJob(user._id,{company:'Native Task Application',position:'Engineer'});
    const before=await StatusHistory.find({userId:user._id}).lean();
    await run('xcodebuild',['test-without-building','-xctestrun',runFile,'-destination',`platform=iOS Simulator,id=${device}`,'-parallel-testing-enabled','NO','-only-testing:JobGenieUITests/FollowUpUITests/testRealTaskLifecycleAndRelaunch','-resultBundlePath',join(work,'tasks-native.xcresult')]);
    const task=await FollowUpTask.findOne({userId:user._id});assert.equal(task.title,'Native follow-up');assert.equal(task.completedAt,null);assert.equal(task.dueAt,null);
    assert.equal(await FollowUpTask.countDocuments({userId:user._id}),1);
    await verifyHistoryWeb({base,jobID:String(nativeJob._id),foreignJobID:String(foreignJob._id),work,tasks:{id:String(task._id)}});
    assert.equal((await listReminders(user._id)).reminders.filter(r=>r.taskId===String(task._id)).length,1);
    await run('xcodebuild',['test-without-building','-xctestrun',runFile,'-destination',`platform=iOS Simulator,id=${device}`,'-parallel-testing-enabled','NO','-only-testing:JobGenieUITests/FollowUpUITests/testWebTaskEditAndNativeDelete','-resultBundlePath',join(work,'tasks-web-to-native.xcresult')]);
    assert.ok((await FollowUpTask.findById(task._id)).deletedAt);
    assert.equal((await listReminders(user._id)).reminders.filter(r=>r.taskId===String(task._id)).length,0);
    assert.deepEqual(await StatusHistory.find({userId:user._id}).lean(),before);
    assert.equal((await Job.findById(nativeJob._id)).status,'applied');
    await writeFile(join(work,'tasks-api-example.json'),JSON.stringify({environment:'isolated native, NextAuth/MongoDB and Chrome',nativeCreateRelaunchCompleteReopenClear:true,webReadAndEdit:true,nativeReadAndDelete:true,taskCountAfterDuplicateChecks:1,applicationStatusUnchanged:true,historyUnchanged:true,foreignApplicationRejected:true,reminderActiveAfterWebReschedule:true,reminderRemovedAfterNativeDelete:true},null,2));
    console.log('PASS native task lifecycle, restart, completion/reopen, cleared deadline, global and application entries, native/web round trip, delete and reminder cleanup.');
  } else if (process.argv.includes('--onboarding-only')) {
    const webFinished = new Date('2026-11-20T12:00:00Z');
    await User.updateOne({ _id:user._id },{$set:{webOnboarding:{outcome:'completed',finishedAt:webFinished}}});
    const second = await User.create({email:'ios-guide-second@example.test',password:await bcrypt.hash('ios-local-test-password',4)});
    console.log('Running native onboarding API and independent platform persistence acceptance.');
    await run('xcodebuild',['test-without-building','-xctestrun',runFile,'-destination',`platform=iOS Simulator,id=${device}`,'-parallel-testing-enabled','NO','-only-testing:JobGenieTests/OnboardingTests/testRealIOSOnboardingAPI','-resultBundlePath',join(work,'onboarding-api.xcresult')]);
    assert.equal((await User.findById(user._id)).iosOnboarding.outcome,'skipped');
    await User.updateOne({_id:user._id},{$unset:{iosOnboarding:''}});
    console.log('Running actual bilingual onboarding, restart, account switching and empty-page actions.');
    await run('xcodebuild',['test-without-building','-xctestrun',runFile,'-destination',`platform=iOS Simulator,id=${device}`,'-parallel-testing-enabled','NO','-only-testing:JobGenieUITests/OnboardingUITests/testRealOnboardingAndEmptyPages','-resultBundlePath',join(work,'onboarding-ui.xcresult')]);
    const owner = await User.findById(user._id), other = await User.findById(second._id);
    assert.equal(owner.iosOnboarding.outcome,'skipped'); assert.equal(owner.webOnboarding.outcome,'completed');
    assert.equal(owner.webOnboarding.finishedAt.toISOString(),webFinished.toISOString());
    assert.equal(other.iosOnboarding.outcome,'completed'); assert.equal(other.webOnboarding,undefined);
    assert.equal((await User.findById(foreign._id)).iosOnboarding,undefined);
    const created = await Job.findOne({userId:user._id}); assert.equal(created.company,'Native Guide');
    const originalIOSDate = owner.iosOnboarding.finishedAt.toISOString();
    await verifyHistoryWeb({base,jobID:String(created._id),foreignJobID:String(foreignJob._id),work,onboarding:true});
    console.log('Running native read after the web update and repeated guide presentation.');
    await run('xcodebuild',['test-without-building','-xctestrun',runFile,'-destination',`platform=iOS Simulator,id=${device}`,'-parallel-testing-enabled','NO','-only-testing:JobGenieUITests/OnboardingUITests/testWebChangeVisibleAfterNativeRefresh','-resultBundlePath',join(work,'onboarding-web-to-native.xcresult')]);
    assert.equal((await User.findById(user._id)).iosOnboarding.finishedAt.toISOString(),originalIOSDate);
    await writeFile(join(work,'onboarding-api-example.json'),JSON.stringify({environment:'isolated NextAuth/MongoDB, Chrome and iPhone simulator',iosOutcome:owner.iosOnboarding.outcome,webOutcome:owner.webOnboarding.outcome,secondIOSOutcome:other.iosOnboarding.outcome,originalWebTimestampPreserved:true,replayedIOSTimestampPreserved:true,foreignPreferencesAbsent:true,nativeCreatedApplicationVisibleOnWeb:true,webUpdateVisibleAfterNativeRefresh:true},null,2));
    console.log('PASS independent platform choices, bilingual onboarding/restart/account isolation, empty-page actions, native/web round trip and immutable terminal timestamps.');
  } else if (process.argv.includes('--feedback-only')) {
    await Promise.all([FeedbackProfile.init(), ProductFeedback.init()]);
    console.log('Running real native feedback APIs and persistence acceptance.');
    await run('xcodebuild', ['test-without-building', '-xctestrun', runFile, '-destination', `platform=iOS Simulator,id=${device}`, '-parallel-testing-enabled', 'NO', '-only-testing:JobGenieTests/FeedbackTests/testRealFeedbackAPI', '-resultBundlePath', join(work, 'feedback-api.xcresult')]);
    const saved = await ProductFeedback.findOne({ userId: user._id });
    assert.equal(saved.overall, 1); assert.equal(saved.recommendation, 2); assert.equal(saved.source, 'manual');
    assert.equal(await ProductFeedback.countDocuments({ userId: user._id }), 1);
    assert((await FeedbackProfile.findById(user._id)).disabledAt);
    await ProductFeedback.deleteMany({ userId: user._id }); await FeedbackProfile.deleteOne({ _id: user._id });
    const today = Date.now(); const day = 86400000;
    await FeedbackProfile.create({ _id: user._id, campaign: 'ios-product-v1', firstSeenAt: new Date(today - 7 * day - 1000), activeDays: [-7, -2, 0].map(offset => new Date(today + offset * day).toISOString().slice(0, 10)) });
    console.log('Running actual automatic invitation timing, later/never, relaunch and manual submission UI.');
    await run('xcodebuild', ['test-without-building', '-xctestrun', runFile, '-destination', `platform=iOS Simulator,id=${device}`, '-parallel-testing-enabled', 'NO', '-only-testing:JobGenieUITests/JobGenieUITests/testRealFeedbackPromptAndPersistence', '-resultBundlePath', join(work, 'feedback-ui.xcresult')]);
    const profile = await FeedbackProfile.findById(user._id);
    assert(profile.disabledAt); assert(profile.submittedAt); assert.equal(profile.invitations.length, 1);
    assert(profile.invitations[0].shownAt); assert.equal(profile.invitations[0].disposition, 'later');
    const result = await ProductFeedback.findOne({ userId: user._id });
    assert.equal(result.overall, 2); assert.equal(result.recommendation, 4);
    assert.equal(result.comment, 'Please improve offline support.'); assert.equal(result.source, 'manual');
    assert.equal(await ProductFeedback.countDocuments({ userId: user._id }), 1);
    assert.equal(await ProductFeedback.countDocuments({ userId: foreign._id }), 0);
    assert.equal(await FeedbackProfile.countDocuments({ _id: foreign._id }), 0);
    await writeFile(join(work, 'feedback-api-example.json'), JSON.stringify({ environment: 'isolated local Next.js/MongoDB and iPhone simulator', campaign: result.campaign, overall: result.overall, recommendation: result.recommendation, comment: result.comment, source: result.source, appVersion: result.appVersion, locale: result.locale, submittedOnce: true, automaticInvitations: profile.invitations.map(item => ({ shown: Boolean(item.shownAt), disposition: item.disposition })), invitationsDisabled: Boolean(profile.disabledAt), foreignUserUnchanged: true }, null, 2));
    console.log('PASS: real native ratings, actual two-minute prompt threshold, snooze/opt-out persistence, relaunch, one response and owner isolation.');
    console.log(`Feedback acceptance evidence: ${work}`);
  } else if (process.argv.includes('--documents-only')) {
    await JobDocument.init();
    console.log('Running native application document API and UI acceptance.');
    await run('xcodebuild', ['test-without-building', '-xctestrun', runFile, '-destination', `platform=iOS Simulator,id=${device}`, '-parallel-testing-enabled', 'NO', '-only-testing:JobGenieTests/JobDocumentTests', '-resultBundlePath', join(work, 'documents-api.xcresult')]);
    const job = await Job.findOne({ userId: user._id, company: 'Native Documents' });
    assert(job); assert.equal(await JobDocument.countDocuments({ jobId: job._id }), 2);
    assert.equal(await UploadedFile.countDocuments({ userId: user._id }), 0);
    const snapshot = await JobDocument.findOne({ jobId: job._id }).select('+fileData');
    await UploadedFile.create({ userId: user._id, name: 'ui-resume.pdf', type: snapshot.type, size: snapshot.size, fileData: snapshot.fileData });
    await run('xcodebuild', ['test-without-building', '-xctestrun', runFile, '-destination', `platform=iOS Simulator,id=${device}`, '-parallel-testing-enabled', 'NO', '-only-testing:JobGenieUITests/JobGenieUITests/testRealDocumentsUI', '-resultBundlePath', join(work, 'documents-ui.xcresult')]);
    assert.equal(await JobDocument.countDocuments({ jobId: job._id }), 3);
    console.log('PASS: native document versions, retry deduplication, library deletion, snapshot download and details/preview UI.');
  } else if (process.argv.includes('--share-only')) {
    console.log('Running Safari share -> native creation -> database persistence acceptance.');
    await run('xcodebuild', ['test-without-building', '-xctestrun', runFile, '-destination', `platform=iOS Simulator,id=${device}`, '-parallel-testing-enabled', 'NO', '-only-testing:JobGenieUITests/JobGenieUITests/testSafariSharedJob', '-resultBundlePath', join(work, 'share-ui.xcresult')]);
    const jobs = await Job.find({ userId: user._id });
    assert.equal(jobs.length, 1); assert.equal(jobs[0].company, 'Safari Acceptance');
    assert.equal(jobs[0].position, 'iOS Engineer'); assert.equal(jobs[0].jobUrl, base + '/login?shared-job=1');
    assert.equal(await StatusHistory.countDocuments({ jobId: jobs[0]._id, userId: user._id }), 1);
    assert.equal(await Job.countDocuments({ userId: foreign._id }), 1);
    console.log('PASS: Safari extension, shared container, native prefill/create, relaunch persistence and owner isolation.');
  } else if (process.argv.includes('--resources-only')) {
    const { job } = await createJob(user._id, { company: 'Native Analytics', position: 'Engineer', dateApplied: new Date(Date.now() - 2 * 86400000).toISOString() });
    await addHistory(user._id, job._id, { status: 'interviewing', date: new Date(Date.now() - 86400000).toISOString() });
    await addHistory(user._id, job._id, { status: 'offer', date: new Date(Date.now() - 60000).toISOString() });
    await createJob(user._id, { company: 'Old Application', position: 'Engineer', dateApplied: '2020-01-01' });
    const privateFile = await UploadedFile.create({ userId: foreign._id, name: 'private.pdf', type: 'application/pdf', size: '1 KB', sizeBytes: 7, fileData: Buffer.from('private') });
    console.log('Running native upload/download and analytics against the disposable backend.');
    await run('xcodebuild', ['test-without-building', '-xctestrun', runFile, '-destination', `platform=iOS Simulator,id=${device}`, '-parallel-testing-enabled', 'NO', '-only-testing:JobGenieTests/ResourceTests/testRealResourcesAPI', '-resultBundlePath', join(work, 'resources-api.xcresult')]);
    const files = await UploadedFile.find({ userId: user._id }).select('+fileData');
    assert.equal(files.length, 1); assert.equal(files[0].name, 'native-resume.pdf'); assert(files[0].fileData.includes(Buffer.from('%PDF-1.4')));
    await verifyHistoryWeb({ base, work, resources: { fileID: String(files[0]._id), foreignFileID: String(privateFile._id), bytes: files[0].fileData.toString('base64') } });
    await run('xcodebuild', ['test-without-building', '-xctestrun', runFile, '-destination', `platform=iOS Simulator,id=${device}`, '-parallel-testing-enabled', 'NO', '-only-testing:JobGenieUITests/JobGenieUITests/testRealResourcesUI', '-resultBundlePath', join(work, 'resources-ui.xcresult')]);
    const roundTrip = await UploadedFile.find({ userId: user._id }).select('+fileData');
    assert.equal(roundTrip.length, 2);
    assert(roundTrip[0].fileData.equals(roundTrip[1].fileData), 'Save to Files and picker upload must preserve exact bytes');
    console.log('PASS: native multipart upload, exact binary download, statistics, web consistency, preview/export UI, relaunch persistence and owner isolation.');
  } else {
    if (!process.argv.includes('--reminders-only')) {
      console.log('Disposable backend ready; running native login/application/history/relaunch/logout acceptance.');
      await run('xcodebuild', ['test-without-building', '-xctestrun', runFile, '-destination', `platform=iOS Simulator,id=${device}`, '-parallel-testing-enabled', 'NO', '-only-testing:JobGenieUITests/JobGenieUITests/testRealBackend', '-resultBundlePath', join(work, 'backend.xcresult')]);
      const jobs = await Job.find({ userId: user._id });
      assert.equal(jobs.length, 1, 'Native test must execute rather than skip');
      assert.equal(jobs[0].company, 'Native Acceptance');
      assert.equal(jobs[0].location, 'Shanghai');
      assert.equal(jobs[0].status, 'interviewing');
      assert.equal(await StatusHistory.countDocuments({ jobId: jobs[0]._id, userId: user._id, deletedAt: null }), 2);
      assert.equal(await StatusHistory.countDocuments({ jobId: jobs[0]._id, userId: user._id, deletedAt: { $ne: null } }), 1);
      assert.equal((await StatusHistory.findOne({ jobId: jobs[0]._id, notes: 'Native interview' })).interviewStage, 'Assessment');
      const nativeHistory = await StatusHistory.findOne({ jobId: jobs[0]._id, notes: 'Native interview' });
      assert(nativeHistory.scheduledTime instanceof Date);
      assert(nativeHistory.deadline instanceof Date);
      assert.equal(nativeHistory.reminderRevision.appointment, 1);
      assert.equal(nativeHistory.reminderRevision.deadline, 1);
      assert.equal(await Job.countDocuments({ userId: foreign._id }), 1);
      console.log('PASS: native history create/edit/delete, correct fallback, Keychain relaunch persistence and local sign-out.');
      await verifyHistoryWeb({ base, jobID: String(jobs[0]._id), foreignJobID: String(foreignJob._id), foreignHistoryID: String(foreignHistory._id), work });
      assert.equal((await Job.findById(jobs[0]._id)).status, 'offer');
      assert.equal((await StatusHistory.findById(foreignHistory._id)).status, 'applied');
      assert.equal(await StatusHistory.countDocuments({ jobId: foreignJob._id }), 1);
      assert.equal(await StatusHistory.countDocuments({ jobId: jobs[0]._id }), 3);
      await run('xcodebuild', ['test-without-building', '-xctestrun', runFile, '-destination', `platform=iOS Simulator,id=${device}`, '-parallel-testing-enabled', 'NO', '-only-testing:JobGenieUITests/JobGenieUITests/testWebHistoryRefresh', '-resultBundlePath', join(work, 'web-to-native.xcresult')]);
      const cleared = await StatusHistory.findById(nativeHistory._id);
      assert.equal(cleared.scheduledTime, null);
      assert.equal(cleared.deadline, null);
      assert.equal((await Job.findById(jobs[0]._id)).status, 'offer');
      console.log('PASS: native schedule persisted across relaunch; web reschedule/clear visible in App; App clear persisted without changing Offer.');
      await Promise.all([MailAccount.init(), ProcessedEmail.init(), PendingItem.init()]);
      await User.updateOne({ _id: user._id }, { $set: { syncMode: 'strict' } });
      const account = await MailAccount.create({ userId: user._id, provider: 'gmail', emailAddress: 'native-mail@example.test', accessToken: 'test-only-expired', expiresAt: new Date(0) });
      await MailAccount.create({ userId: foreign._id, provider: 'gmail', emailAddress: 'foreign-mail@example.test', accessToken: 'test-only-expired', expiresAt: new Date(0) });
      const receivedAt = new Date(Date.now() - 60000);
      await ProcessedEmail.create({ userId: user._id, accountId: account._id, provider: 'gmail', messageId: 'native-mail-fixture', status: 'failed', attempts: 1,
        receivedAt, raw: { id: 'native-mail-fixture', subject: 'Application received at Native Mail Co', from: 'hiring@example.test', receivedAt,
          bodyText: 'Thank you for applying. We have received your application.\nCompany: Native Mail Co\nPosition: Engineer' } });
      await PendingItem.create({ userId: user._id, accountId: account._id, provider: 'gmail', messageId: 'ignore-fixture', subject: 'Ignore this fixture', status: 'pending' });
      await run('xcodebuild', ['test-without-building', '-xctestrun', runFile, '-destination', `platform=iOS Simulator,id=${device}`, '-parallel-testing-enabled', 'NO', '-only-testing:JobGenieUITests/JobGenieUITests/testRealMailBackend', '-resultBundlePath', join(work, 'mail.xcresult')]);
      const processed = await ProcessedEmail.findOne({ messageId: 'native-mail-fixture' });
      assert.equal(processed.status, 'succeeded'); assert.equal(processed.attempts, 2);
      const reviewed = await PendingItem.findOne({ messageId: 'native-mail-fixture' });
      assert.equal(reviewed.status, 'accepted');
      assert.equal(await StatusHistory.countDocuments({ jobId: reviewed.jobId }), 1);
      assert.equal((await Job.findById(reviewed.jobId)).company, 'Native Mail Co');
      assert.equal((await PendingItem.findOne({ messageId: 'ignore-fixture' })).status, 'ignored');
      assert.equal((await MailAccount.findById(account._id)).lastSync.errorStages[0], 'ingest');
      assert.equal(await Job.countDocuments({ userId: foreign._id }), 1);
      console.log('PASS: native retry, partial sync result, explicit application review, ignore, relaunch persistence and mailbox owner isolation. No external provider calls.');
    }
    console.log('Running native reminder and web interoperability acceptance.');
    const { job: reminderJob } = await createJob(user._id, { company: 'Native Reminder', position: 'Engineer', dateApplied: '2020-01-01' });
    const { statusHistory: reminderEntry } = await addHistory(user._id, reminderJob._id, { status: 'interviewing', date: '2020-02-01', scheduledTime: new Date(Date.now() + 30 * 60000).toISOString(), deadline: new Date(Date.now() + 40 * 60000).toISOString() });
    const { statusHistory: privateReminder } = await addHistory(foreign._id, foreignJob._id, { status: 'interviewing', scheduledTime: new Date(Date.now() + 30 * 60000).toISOString() });
    await run('xcodebuild', ['test-without-building', '-xctestrun', runFile, '-destination', `platform=iOS Simulator,id=${device}`, '-parallel-testing-enabled', 'NO', '-only-testing:JobGenieUITests/JobGenieUITests/testRealRemindersBackend', '-resultBundlePath', join(work, 'reminders.xcresult')]);
    const savedReminder = await StatusHistory.findById(reminderEntry._id);
    assert.equal(savedReminder.reminderState.appointment.status, 'read');
    assert.equal(savedReminder.reminderState.deadline.status, 'cancelled');
    assert.equal((await User.findById(user._id)).reminderSettings.leadMinutes, 1440);
    assert.equal((await Job.findById(reminderJob._id)).status, 'interviewing');
    assert.equal((await StatusHistory.findById(privateReminder._id)).reminderState?.appointment?.status, undefined);
    await verifyHistoryWeb({ base, jobID: String(reminderJob._id), foreignJobID: String(foreignJob._id), foreignHistoryID: String(privateReminder._id), work, reminder: { historyID: String(reminderEntry._id) } });
    await run('xcodebuild', ['test-without-building', '-xctestrun', runFile, '-destination', `platform=iOS Simulator,id=${device}`, '-parallel-testing-enabled', 'NO', '-only-testing:JobGenieUITests/JobGenieUITests/testWebReminderRescheduleAndNativeClear', '-resultBundlePath', join(work, 'web-reminders-to-native.xcresult')]);
    const clearedReminder = await StatusHistory.findById(reminderEntry._id);
    assert.equal(clearedReminder.scheduledTime, null); assert.equal(clearedReminder.deadline, null);
    assert.equal(clearedReminder.reminderRevision.appointment, 2);
    assert.equal((await Job.findById(reminderJob._id)).status, 'interviewing');
    console.log('PASS: native reminder read/snooze/cancel/relaunch, web interoperability, invalidation after rescheduling/clearing and owner isolation.');
  }
  console.log(`Results: ${work}`);
} catch (error) {
  console.error(`Acceptance failed. Logs: ${work}`);
  console.error(serverOutput);
  throw error;
} finally {
  if (server) { const exited = once(server, 'exit'); server.kill('SIGTERM'); await exited; }
  await mongoose.disconnect();
  await replica?.stop();
}

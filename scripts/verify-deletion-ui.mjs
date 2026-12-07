import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import User from '../lib/models/User.js';
import FeedbackProfile from '../lib/models/FeedbackProfile.js';
import { accountDataModels } from '../lib/account/deletion.js';

export async function verifyDeletion({ user, foreignJob, send, evaluate, wait, click, fill, base }) {
  const directory = '/private/tmp/jobgenie-deletion-captures'; await mkdir(directory, { recursive: true });
  const foreignId = String(foreignJob.userId);
  const foreignBefore = await Promise.all([User, ...accountDataModels].map(model => model.find(model === User ? { _id: foreignId } : { userId: foreignId }).lean()));
  // Seed every account-owned collection, including file bytes, using unique
  // synthetic join identities. This browser profile has no production state.
  for (const model of accountDataModels) await model.collection.insertOne({ userId: user._id,
    jobId: user._id, accountId: user._id, messageId: 'browser-cleanup-fixture', kind: 'resume', version: 1,
    company: 'Deletion fixture', position: 'Engineer', status: 'applied', dateApplied: new Date(), createdAt: new Date(),
    fileData: Buffer.from('synthetic private bytes'), accessToken: 'synthetic-token' });
  await FeedbackProfile.collection.insertOne({ _id: user._id, campaign: 'ios-product-v1', firstSeenAt: new Date(), activeDays: [], invitations: [] });
  await send('Page.navigate', { url: `${base}/dashboard/account` });
  await wait('!!document.querySelector("[data-account-page]")', 'account page');
  assert.equal(await evaluate("document.querySelector('button[type=submit]').disabled"), true);
  await evaluate(`localStorage.setItem('jobgenie:web-onboarding:v1:${user._id}','skipped');localStorage.setItem('jobgenie.feedback.web.${user._id}.ios-product-v1','{}');localStorage.setItem('jobgenie:web-onboarding:v1:foreign','completed')`);
  const peer = await send('Runtime.evaluate', { expression: `!!window.open('${base}/dashboard/account','deletion-peer')`, userGesture: true, returnByValue: true });
  assert.equal(peer.result.value, true);
  await fill('[name=currentPassword]', 'wrong-password'); await fill('[name=deleteConfirmation]', 'delete');
  assert.equal(await evaluate("document.querySelector('button[type=submit]').disabled"), true);
  await fill('[name=deleteConfirmation]', 'DELETE'); await click('Delete account');
  await wait('!!document.querySelector("dialog[open]")', 'explicit final confirmation');
  assert.equal(await User.countDocuments({ _id: user._id }), 1);
  await click('Cancel'); assert.equal(await User.countDocuments({ _id: user._id }), 1);
  assert.equal(await evaluate("document.querySelector('[name=currentPassword]').value"), '');
  await fill('[name=currentPassword]', 'wrong-password'); await click('Delete account'); await evaluate("document.querySelector('[data-delete-confirm]').click()");
  await wait("document.querySelector('[role=alert]')?.textContent.includes('Current password is incorrect')", 'incorrect password is recoverable');
  assert.equal(await User.countDocuments({ _id: user._id }), 1);
  await fill('[name=currentPassword]', 'local-ui-test-only'); await click('Delete account');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  let capture = await send('Page.captureScreenshot', { format: 'png' }); await writeFile(`${directory}/deletion-confirm-desktop.png`, Buffer.from(capture.data, 'base64'));
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await wait('document.documentElement.scrollWidth<=391', 'mobile account layout');
  capture = await send('Page.captureScreenshot', { format: 'png' }); await writeFile(`${directory}/deletion-confirm-mobile.png`, Buffer.from(capture.data, 'base64'));
  await evaluate("document.querySelector('[data-delete-confirm]').click()");
  await wait("location.pathname==='/login'", 'deleted account signed out');
  assert.equal(await User.countDocuments({ _id: user._id }), 0);
  for (const model of accountDataModels) assert.equal(await model.countDocuments({ userId: user._id }), 0, model.modelName);
  assert.equal(await FeedbackProfile.countDocuments({ _id: user._id }), 0);
  assert.equal(await evaluate(`localStorage.getItem('jobgenie:web-onboarding:v1:${user._id}')`), null);
  assert.equal(await evaluate("localStorage.getItem('jobgenie:web-onboarding:v1:foreign')"), 'completed');
  await send('Runtime.evaluate', { expression: "window.deletionPeer=window.open('','deletion-peer')", userGesture: true });
  await wait("window.deletionPeer?.location.pathname==='/login'", 'peer tab deletion signal');
  await evaluate('window.deletionPeer.close()');
  const denied = await evaluate("fetch('/api/jobs',{cache:'no-store'}).then(r=>r.status)"); assert.equal(denied, 401);
  await send('Page.navigate', { url: `${base}/dashboard/jobs` }); await wait("location.pathname==='/login'", 'reload cannot restore dashboard');
  const foreignAfter = await Promise.all([User, ...accountDataModels].map(model => model.find(model === User ? { _id: foreignId } : { userId: foreignId }).lean()));
  assert.deepEqual(foreignAfter, foreignBefore);
  await writeFile(`${directory}/deletion-browser-example.json`, JSON.stringify({ environment: 'isolated NextAuth, MongoDB and Chrome',
    explicitPhraseAndFinalConfirmation: true, cancellationDidNotDelete: true, incorrectPasswordDidNotDelete: true,
    allOwnedCollectionsEmpty: true, binaryAttachmentsAndVersionsRemoved: true, foreignRecordsUnchanged: true,
    accountScopedPreferencesRemoved: true, peerTabSignedOut: true, anonymousOldAPIStatus: denied, reloadCannotRestoreAccount: true }, null, 2));
  console.log('PASS actual browser deletion, exact confirmation, cancel, wrong-password recovery, all-collection cleanup, ownership, local preference removal, peer-tab sign-out and reload/session rejection.');
}

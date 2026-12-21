// Same disposable database as the native UI acceptance. Never uses a real profile.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export async function verifyHistoryWeb({ base, jobID, foreignJobID, foreignHistoryID, work, reminder, resources, onboarding, tasks, exports, pins, tags }) {
  const profile = await mkdtemp(join(tmpdir(), 'jobgenie-native-web-'));
  let chrome, socket;
  const pending = new Map();
  async function until(check, label) {
    for (let i = 0; i < 150; i++) { try { if (await check()) return; } catch {} await delay(200); }
    throw new Error(`Timeout: ${label}`);
  }
  try {
    chrome = spawn(process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--use-mock-keychain',
      '--password-store=basic', '--disable-background-networking', '--disable-extensions', '--no-proxy-server',
      '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
    ], { stdio: 'ignore' });
    const portFile = join(profile, 'DevToolsActivePort');
    await until(async () => !!await readFile(portFile, 'utf8'), 'Chrome');
    const port = (await readFile(portFile, 'utf8')).split('\n')[0];
    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    socket = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl);
    await once(socket, 'open');
    let serial = 0;
    socket.addEventListener('message', event => {
      const message = JSON.parse(event.data);
      const item = pending.get(message.id);
      if (item) { pending.delete(message.id); clearTimeout(item.timer); message.error ? item.reject(new Error(message.error.message)) : item.resolve(message.result); }
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++serial;
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(method)); }, 30000);
      pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params }));
    });
    const evaluate = async expression => {
      const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description);
      return result.result.value;
    };
    const wait = (expression, label) => until(() => evaluate(expression), label);
    const fill = (selector, value) => evaluate(`(() => {
      const input = document.querySelector(${JSON.stringify(selector)});
      const proto = input.tagName === 'SELECT' ? HTMLSelectElement.prototype : input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    const click = (label, scope = 'document', index = 0) => evaluate(`[...${scope}.querySelectorAll('button')].filter(b => b.textContent.trim() === ${JSON.stringify(label)})[${index}].click()`);
    await send('Page.enable'); await send('Runtime.enable');
    await send('Page.navigate', { url: `${base}/login` });
    await wait(`(() => { const f=document.querySelector('form'); return f && Object.keys(f).some(k => k.startsWith('__reactProps') && typeof f[k].onSubmit === 'function'); })()`, 'login hydration');
    await fill('#email', 'ios-acceptance@example.test'); await fill('#password', 'ios-local-test-password'); await click('Sign in');
    if (tags) {
      const card=`document.querySelector('[data-rfd-draggable-id="${jobID}"]')`;
      await wait(`!!${card}?.querySelector('[aria-label="Tags"]')`,'native tags visible on web');
      assert.deepEqual(await evaluate(`fetch('/api/jobs/${jobID}').then(r=>r.json()).then(d=>d.job.tags)`),['Remote','Priority']);
      await evaluate(`[...${card}.querySelectorAll('button')].find(b=>b.textContent==='Edit Job').click()`);
      await wait(`!!document.querySelector('#application-tag-input')`,'web tag editor');
      await evaluate(`document.querySelector('button[aria-label="Remove tag Priority"]').click()`);
      await fill('#application-tag-input','内推');await click('Save Changes');
      await wait(`!document.querySelector('#application-tag-input')`,'web tag update saved');
      await send('Page.reload');await wait(`!!${card}?.querySelector('[aria-label="Tags"]')`,'web tag refresh');
      assert.deepEqual(await evaluate(`fetch('/api/jobs/${jobID}').then(r=>r.json()).then(d=>d.job.tags)`),['Remote','内推']);
      assert.equal(await evaluate(`fetch('/api/jobs/${foreignJobID}',{method:'PATCH',headers:{'Content-Type':'application/json'},body:'{"tags":["Forged"]}'}).then(r=>r.status)`),404);
      await evaluate(`${card}.scrollIntoView({block:'center'})`);
      await writeFile(join(work,'web-tags-round-trip.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
      console.log('PASS native tags appear on web; actual web tag editing persists Chinese data; foreign owner denied.');return;
    }
    if (pins) {
      const card = `document.querySelector('[data-rfd-draggable-id="${jobID}"]')`;
      await wait(`location.pathname === '/dashboard/jobs'`, 'pin credential login completed');
      try { await wait(`!!${card}?.querySelector('button[aria-pressed="true"]')`, 'native pin visible on web'); }
      catch (error) {
        await writeFile(join(work,'web-pin-failure.json'),JSON.stringify(await evaluate(`({path:location.pathname,text:document.body.innerText,card:!!${card}})`),null,2));
        throw error;
      }
      assert.equal(await evaluate(`fetch('/api/jobs/${foreignJobID}',{method:'PATCH',headers:{'Content-Type':'application/json'},body:'{"pinned":true}'}).then(r=>r.status)`),404);
      await evaluate(`${card}.querySelector('button[aria-pressed]').click()`);
      await wait(`!!${card}?.querySelector('button[aria-pressed="false"]')`,'web unpin saved');
      await send('Page.reload');await wait(`!!${card}?.querySelector('button[aria-pressed="false"]')`,'web unpin after reload');
      await writeFile(join(work,'web-pin-round-trip.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
      console.log('PASS native pin appears on web; web unpin persists; foreign pin request rejected.');return;
    }
    if (exports) {
      await wait(`location.pathname === '/dashboard/jobs'`,'export credential login completed');
      await send('Page.navigate',{url:`${base}/dashboard/export`});
      await wait(`!!document.querySelector('[data-export-page]')`,'native/web export page');
      const results=await evaluate(`Promise.all(['applications','history','tasks'].map(async kind=>{const r=await fetch('/api/exports?kind='+kind+'&timeZone=UTC');return {kind,status:r.status,count:Number(r.headers.get('x-export-row-count')),bytes:[...new Uint8Array(await r.arrayBuffer())]}}))`);
      for(const result of results) {
        assert.equal(result.status,200);await writeFile(join(work,`web-native-${result.kind}.csv`),Buffer.from(result.bytes));
      }
      assert.equal(await evaluate(`fetch('/api/exports?kind=history&jobId=${foreignJobID}').then(r=>r.status)`),404);
      const screenshot=await send('Page.captureScreenshot',{format:'png'});await writeFile(join(work,'web-native-export.png'),Buffer.from(screenshot.data,'base64'));
      console.log('PASS web reads the same native export datasets and rejects foreign application scope.');return;
    }
    if (tasks) {
      await wait(`location.pathname === '/dashboard/jobs'`,'credential login completed');
      await send('Page.navigate',{url:`${base}/dashboard/todo`});
      const row=`document.querySelector('[data-task-id="${tasks.id}"]')`;
      await wait(`${row}?.textContent.includes('Native follow-up')`,'native task visible on web');
      assert.equal(await evaluate(`fetch('/api/tasks?jobId=${foreignJobID}').then(r=>r.status)`),404);
      const before=await evaluate(`fetch('/api/tasks').then(r=>r.json())`);
      const task=before.tasks.find(t=>t._id===tasks.id);assert.equal(task.dueAt,null);assert.equal(task.completedAt,null);
      assert.equal(await evaluate(`fetch('/api/tasks/${tasks.id}',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({version:${task.version},title:'Web changed follow-up',dueAt:new Date(Date.now()+1800000).toISOString()})}).then(r=>r.status)`),200);
      await send('Page.reload');await wait(`${row}?.textContent.includes('Web changed follow-up')`,'web task edit survives reload');
      await evaluate(`${row}.scrollIntoView({block:'center'})`);
      const screenshot=await send('Page.captureScreenshot',{format:'png'});await writeFile(join(work,'web-task-round-trip.png'),Buffer.from(screenshot.data,'base64'));
      console.log('PASS native-created task appears on web, web edit persists and foreign application access is rejected.');return;
    }
    if (onboarding) {
      const card = `document.querySelector('[data-rfd-draggable-id="${jobID}"]')`;
      await wait(`!!${card}`, 'native onboarding-created application on web');
      assert((await evaluate(`${card}.textContent`)).includes('Native Guide'));
      assert.deepEqual(await evaluate("fetch('/api/onboarding').then(r=>r.json())"),{eligible:false,outcome:'completed'});
      assert.deepEqual(await evaluate("fetch('/api/onboarding/ios').then(r=>r.json())"),{eligible:false,outcome:'skipped'});
      assert.equal(await evaluate(`fetch('/api/jobs/${foreignJobID}').then(r=>r.status)`),404);
      assert.equal(await evaluate(`fetch('/api/jobs/${jobID}',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({company:'Native Guide Web'})}).then(r=>r.status)`),200);
      await send('Page.reload'); await wait(`${card}?.textContent.includes('Native Guide Web')`,'web update persists after reload');
      await evaluate(`${card}.scrollIntoView({block:'center'})`);
      await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
      const screenshot = await send('Page.captureScreenshot',{format:'png'});
      await writeFile(join(work,'web-onboarding-round-trip.png'),Buffer.from(screenshot.data,'base64'));
      console.log('PASS native-created application appears on web, independent guide states and foreign isolation, then a persisted web edit.');
      return;
    }
    if (resources) {
      await wait(`location.pathname === '/dashboard/jobs'`, 'login redirect');
      const stats = await evaluate(`fetch('/api/stats?days=30&timeZone=Asia%2FShanghai').then(r=>r.json())`);
      assert.equal(stats.currentStatus.total, 2); assert.equal(stats.cohort.total, 1);
      assert.equal(stats.cohort.conversion.interviewToOffer.percent, 100);
      const files = await evaluate(`fetch('/api/uploads').then(r=>r.json())`);
      assert.deepEqual(files.files.map(f=>f.id), [resources.fileID]);
      const bytes = await evaluate(`fetch('/api/uploads/download/${resources.fileID}').then(r=>r.arrayBuffer()).then(b=>btoa(String.fromCharCode(...new Uint8Array(b))))`);
      assert.equal(bytes, resources.bytes);
      assert.equal(await evaluate(`fetch('/api/uploads/download/${resources.foreignFileID}').then(r=>r.status)`), 404);
      for (const path of ['/api/uploads', '/api/stats', `/api/uploads/download/${resources.fileID}`]) assert.equal((await fetch(base + path)).status, 401);
      await send('Page.navigate', { url: `${base}/dashboard/upload` });
      await wait(`document.body.textContent.includes('native-resume.pdf')`, 'native attachment visible on web');
      const screenshot = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(work, 'web-attachments.png'), Buffer.from(screenshot.data, 'base64'));
      console.log('PASS: native upload visible on web, exact file bytes, matching statistics and foreign/anonymous access rejected.');
      return;
    }
    if (reminder) {
      await wait(`location.pathname === '/dashboard/jobs'`, 'login redirect');
      await send('Page.navigate', { url: `${base}/dashboard/reminders` });
      await wait(`document.querySelector('[aria-label="Reminder list"]')?.getAttribute('aria-busy') === 'false'`, 'reminders loaded');
      await click('Handled');
      const scope = kind => `document.querySelector('[data-reminder-id="${reminder.historyID}:${kind}:0"]')`;
      await wait(`${scope('appointment')}?.textContent.includes('Read')`, 'native read visible on web');
      assert(await evaluate(`${scope('deadline')}.textContent.includes('Cancelled')`));
      assert.equal(await evaluate('document.querySelector("select[name=leadMinutes]").value'), '1440');
      const request = (path, body) => evaluate(`fetch(${JSON.stringify(path)}, {method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(${JSON.stringify(body)})}).then(r => r.status)`);
      assert.equal(await request(`/api/jobs/${jobID}/status-history/${reminder.historyID}`, { scheduledTime: new Date(Date.now() + 45 * 60000).toISOString(), deadline: null }), 200);
      assert.equal(await request('/api/reminders', { historyId: reminder.historyID, kind: 'appointment', revision: 0, action: 'read' }), 409);
      assert.equal(await request('/api/reminders', { historyId: foreignHistoryID, kind: 'appointment', revision: 0, action: 'read' }), 404);
      await send('Page.reload');
      await wait(`document.querySelector('[data-reminder-id="${reminder.historyID}:appointment:1"]')?.textContent.includes('Unread')`, 'new reminder after web reschedule');
      assert.equal((await fetch(`${base}/api/reminders`)).status, 401);
      const screenshot = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(work, 'web-reminders.png'), Buffer.from(screenshot.data, 'base64'));
      console.log('PASS: native read/cancel/settings visible on web; web reschedule resets only the occurrence; stale and foreign actions rejected.');
      return;
    }
    const card = `document.querySelector('[data-rfd-draggable-id="${jobID}"]')`;
    await wait(`!!${card}`, 'native-created application');
    assert.match(await evaluate(`${card}.closest('.shadow').querySelector('h2').textContent`), /Interviewing/);
    await evaluate(`${card}.click()`);
    await wait(`document.querySelector('dialog[open]')?.textContent.includes('Native interview')`, 'native timeline on web');
    assert.equal(await evaluate(`document.querySelectorAll('dialog li').length`), 2);
    assert.equal(await evaluate(`document.querySelector('dialog').textContent.includes('Temporary offer')`), false);
    await click('Edit History', 'document.querySelector("dialog[open]")', 1);
    await wait(`document.querySelectorAll('dialog[open]').length === 2`, 'history editor');
    assert(await evaluate(`!!document.querySelector('dialog:last-of-type input[name=scheduledTime]').value`));
    assert(await evaluate(`!!document.querySelector('dialog:last-of-type input[name=deadline]').value`));
    await fill('dialog:last-of-type input[name=scheduledTime]', '');
    await fill('dialog:last-of-type input[name=deadline]', '2030-10-20T09:30');
    await fill('dialog:last-of-type select[name=status]', 'offer');
    await fill('dialog:last-of-type textarea[name=notes]', 'Web updated history');
    await click('Save Changes', '[...document.querySelectorAll("dialog[open]")].at(-1)');
    await wait(`document.querySelectorAll('dialog[open]').length === 1 && document.querySelector('dialog').textContent.includes('Current status: Offer')`, 'web status recalculation');
    await send('Page.reload');
    await wait(`!!${card}`, 'web reload');
    assert.match(await evaluate(`${card}.closest('.shadow').querySelector('h2').textContent`), /Offer/);
    await evaluate(`${card}.click()`);
    await wait(`document.querySelector('dialog[open]')?.textContent.includes('Web updated history')`, 'web edit after reload');
    const status = (path, method = 'GET', body) => evaluate(`fetch(${JSON.stringify(path)}, { method:${JSON.stringify(method)}, headers:{'Content-Type':'application/json'}, ${body ? `body:JSON.stringify(${JSON.stringify(body)}),` : ''} }).then(r => r.status)`);
    for (const method of ['GET', 'POST']) {
      assert.equal(await status(`/api/jobs/${foreignJobID}/status-history`, method, method === 'POST' ? { status: 'offer' } : undefined), 404);
    }
    for (const parent of [foreignJobID, jobID]) for (const method of ['PATCH', 'DELETE']) {
      assert.equal(await status(`/api/jobs/${parent}/status-history/${foreignHistoryID}`, method, method === 'PATCH' ? { status: 'rejected' } : undefined), 404);
    }
    assert.equal(await status(`/api/jobs/${foreignJobID}/status-history/${foreignHistoryID}`, 'PATCH', { deadline: null }), 404);
    assert.equal(await status(`/api/jobs/${jobID}/status-history/${foreignHistoryID}`, 'PATCH', { scheduledTime: null }), 404);
    assert.equal(await status(`/api/jobs/${jobID}/status-history`, 'POST', { status: 'offer', statusApplied: true }), 400);
    for (const [path, method] of [[`/api/jobs/${jobID}/status-history`, 'GET'], [`/api/jobs/${jobID}/status-history`, 'POST'], [`/api/jobs/${jobID}/status-history/${foreignHistoryID}`, 'PATCH'], [`/api/jobs/${jobID}/status-history/${foreignHistoryID}`, 'DELETE']]) {
      assert.equal((await fetch(base + path, { method })).status, 401);
    }
    const screenshot = await send('Page.captureScreenshot', { format: 'png' });
    await writeFile(join(work, 'web-history.png'), Buffer.from(screenshot.data, 'base64'));
    console.log('PASS: native history visible after web reload; web edit persisted; owner/parent isolation and unauthenticated history access rejected.');
  } finally {
    for (const item of pending.values()) { clearTimeout(item.timer); item.reject(new Error('Browser closed')); }
    socket?.close();
    if (chrome && chrome.exitCode === null) { const exited = once(chrome, 'exit'); chrome.kill('SIGTERM'); await exited; }
    await rm(profile, { recursive: true, force: true });
  }
}

import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import Job from '../lib/models/Job.js';
import StatusHistory from '../lib/models/StatusHistory.js';
import { createJob, archiveJob } from '../lib/jobs/jobMutations.js';

export async function verifyPins({ user, foreignJob, send, evaluate, wait, base }) {
  const {job:old}=await createJob(user._id,{company:'Pin Alpha',position:'Engineer'});
  const {job:newer}=await createJob(user._id,{company:'Pin Beta',position:'Designer'});
  await Job.updateOne({_id:old._id},{$set:{createdAt:new Date('2026-01-01')}});
  await Job.updateOne({_id:newer._id},{$set:{createdAt:new Date('2026-01-02')}});
  const navigate=async()=>{await send('Page.navigate',{url:`${base}/dashboard/jobs`});await wait(`!!document.querySelector('button[aria-label="Pin Pin Alpha"],button[aria-label="Unpin Pin Alpha"]')`,'pin board');};
  const order=()=>evaluate(`[...document.querySelectorAll('[data-rfd-draggable-id] h3')].map(n=>n.textContent).filter(s=>s.startsWith('Pin '))`);
  const pin=async(company,action)=>{const selector=`button[aria-label="${action} ${company}"]`;await wait(`!!document.querySelector(${JSON.stringify(selector)})&&!document.querySelector(${JSON.stringify(selector)}).disabled`,'pin enabled');await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);await wait(`!!document.querySelector('button[aria-label="${action==='Pin'?'Unpin':'Pin'} ${company}"]')`,'pin confirmed');};
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await navigate();assert.deepEqual(await order(),['Pin Beta','Pin Alpha']);
  const count=await StatusHistory.countDocuments({jobId:old._id});
  await pin('Pin Alpha','Pin');assert.deepEqual(await order(),['Pin Alpha','Pin Beta']);
  assert.equal((await Job.findById(old._id)).pinned,true);
  await navigate();assert.deepEqual(await order(),['Pin Alpha','Pin Beta']);
  const request=async(id,body)=>evaluate(`fetch('/api/jobs/${id}',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(${JSON.stringify(body)})}).then(r=>r.status)`);
  assert.equal(await request(foreignJob._id,{pinned:true}),404);
  assert.equal(await request(old._id,{pinned:'false'}),400);
  assert.equal(await StatusHistory.countDocuments({jobId:old._id}),count);
  const dir=process.env.PROGRESS_CAPTURE_DIR||join(tmpdir(),'jobgenie-pin-captures');await mkdir(dir,{recursive:true});
  await evaluate(`document.querySelector('[data-rfd-draggable-id="${old._id}"]').scrollIntoView({block:'center'})`);
  await writeFile(join(dir,'pins-desktop.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  await wait('document.documentElement.scrollWidth<=innerWidth','mobile width');
  await writeFile(join(dir,'pins-mobile.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
  await pin('Pin Alpha','Unpin');assert.deepEqual(await order(),['Pin Beta','Pin Alpha']);
  await navigate();assert.deepEqual(await order(),['Pin Beta','Pin Alpha']);
  // Failed network writes leave the previous state intact and offer retry.
  await evaluate(`window.__pinFetch=window.fetch;window.fetch=(url,...args)=>String(url).includes('/api/jobs/${old._id}')?Promise.reject(new Error('isolated network failure')):window.__pinFetch(url,...args)`);
  await evaluate(`document.querySelector('button[aria-label="Pin Pin Alpha"]').click()`);
  await wait(`document.querySelector('[role="alert"]')?.textContent.includes('Unable to update the pin')`,'failure feedback');
  assert.equal(await evaluate(`document.querySelector('button[aria-label="Pin Pin Alpha"]').getAttribute('aria-pressed')`),'false');
  await evaluate('window.fetch=window.__pinFetch');await pin('Pin Alpha','Pin');
  await archiveJob(user._id,old._id,true);
  await send('Page.navigate',{url:`${base}/dashboard/jobs`});await wait(`!!document.querySelector('button[aria-label="Pin Pin Beta"]')`,'active board');
  assert.equal(await evaluate(`!!document.querySelector('button[aria-label="Unpin Pin Alpha"]')`),false);
  await archiveJob(user._id,old._id,false);await navigate();assert.deepEqual(await order(),['Pin Alpha','Pin Beta']);
  await writeFile(join(dir,'pins-example.json'),JSON.stringify({environment:'isolated local Next.js and MongoDB',pinRefreshPersistence:true,unpinRestoresCreatedOrder:true,archiveRestorePreservesPin:true,historyUnchanged:true,foreignUpdateStatus:404,invalidBooleanStatus:400,failedWritePreservesState:true,mobileWidth:390},null,2));
  console.log('PASS: pin/unpin, refresh, original ordering, archive/restore, unchanged history, owner checks, invalid input, network recovery and mobile layout.');
}

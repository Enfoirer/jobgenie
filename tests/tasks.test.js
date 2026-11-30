import assert from 'node:assert/strict';
import {before,after,beforeEach,test} from 'node:test';
import {randomUUID} from 'node:crypto';
import mongoose from 'mongoose';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import User from '../lib/models/User.js';
import Job from '../lib/models/Job.js';
import StatusHistory from '../lib/models/StatusHistory.js';
import FollowUpTask from '../lib/models/FollowUpTask.js';
import {createJob,archiveJob,deleteJob,updateJob} from '../lib/jobs/jobMutations.js';
import {createTask,changeTask,listTasks} from '../lib/tasks/tasks.js';
import {createTaskHandler} from '../lib/tasks/routeHandler.js';
import {listSchedule} from '../lib/schedule/listSchedule.js';
import {listReminders,actOnReminder,saveReminderSettings} from '../lib/reminders/reminders.js';
const now=Date.parse('2030-12-01T10:00:00Z'),at=m=>new Date(now+m*60000).toISOString();
let replica,user,other,job;
before(async()=>{process.env.MONGOMS_DOWNLOAD_DIR||='/private/tmp/jobgenie-mongodb-binaries';replica=await MongoMemoryReplSet.create({replSet:{count:1,storageEngine:'wiredTiger'}});await mongoose.connect(replica.getUri());await Promise.all([User,Job,StatusHistory,FollowUpTask].map(m=>m.init()));});
after(async()=>{await mongoose.disconnect();await replica?.stop();});
beforeEach(async()=>{await Promise.all([User,Job,StatusHistory,FollowUpTask].map(m=>m.deleteMany({})));user=await User.create({email:'tasks@example.test',password:'test-only'});other=await User.create({email:'other@example.test',password:'test-only'});({job}=await createJob(user._id,{company:'Task Company',position:'Engineer'}));});
const body=(changes={})=>({jobId:String(job._id),title:'Contact HR',notes:'Ask about next steps',dueAt:at(30),reminderEnabled:true,requestId:randomUUID(),...changes});
const add=async changes=>(await createTask(user._id,body(changes))).task;
const status=n=>e=>e.status===n;
const reminders=()=>listReminders(user._id,now);
const act=(task,action,revision=0)=>actOnReminder(user._id,{taskId:task._id,kind:'task',revision,action},now);

test('task creation, metadata edits, completion and reopening preserve application/history',async()=>{
 const before=await StatusHistory.find({}).lean(),task=await add();
 const edited=(await changeTask(user._id,task._id,{title:'Prepare interview',notes:'Review systems',version:0})).task;
 const done=(await changeTask(user._id,task._id,{completed:true,version:edited.version})).task;
 assert.ok(done.completedAt);const reopened=(await changeTask(user._id,task._id,{completed:false,version:done.version})).task;assert.equal(reopened.completedAt,null);
 assert.equal((await Job.findById(job._id)).status,'applied');assert.deepEqual(await StatusHistory.find({}).lean(),before);
 assert.equal((await listTasks(user._id,String(job._id))).tasks[0].title,'Prepare interview');
});
test('concurrent duplicate creation requests return one task and tombstones prevent recreation',async()=>{
 const data=body(),results=await Promise.all(Array.from({length:5},()=>createTask(user._id,data)));
 assert.equal(new Set(results.map(r=>r.task._id)).size,1);assert.equal(await FollowUpTask.countDocuments(),1);
 await assert.rejects(createTask(user._id,{...data,title:'Changed intent'}),status(409));
 await changeTask(user._id,results[0].task._id,{version:0},true);await assert.rejects(createTask(user._id,data),status(409));
});
test('foreign records, task reassignment and protected fields are rejected',async()=>{
 const task=await add();assert.deepEqual((await listTasks(other._id)).tasks,[]);
 await assert.rejects(listTasks(other._id,String(job._id)),status(404));
 await assert.rejects(createTask(other._id,body()),status(404));
 for(const data of [{jobId:String(job._id)},{userId:String(other._id)},{completedAt:at(0)},{reminderRevision:999}])await assert.rejects(changeTask(user._id,task._id,{version:0,...data}),status(400));
 await assert.rejects(changeTask(other._id,task._id,{completed:true,version:0}),status(404));
 await assert.rejects(changeTask(other._id,task._id,{version:0},true),status(404));
});
test('invalid dates, blank titles, huge notes, booleans and request identities are rejected',async()=>{
 for(const changes of [{title:' '},{title:'x'.repeat(201)},{notes:'x'.repeat(4001)},{dueAt:'2030-02-30T10:00:00Z'},{dueAt:'2030-12-01T10:00'},{dueAt:'2101-01-01T00:00:00Z'},{reminderEnabled:1},{requestId:'bad'},{jobId:'bad'},{completed:true}])await assert.rejects(createTask(user._id,body(changes)),status(400));
});
test('optimistic versions reject concurrent edits and stale deletion',async()=>{
 const task=await add();const outcomes=await Promise.allSettled([changeTask(user._id,task._id,{title:'A',version:0}),changeTask(user._id,task._id,{title:'B',version:0})]);
 assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);assert.equal(outcomes.find(r=>r.status==='rejected').reason.status,409);
 await assert.rejects(changeTask(user._id,task._id,{version:0},true),status(409));
});
test('undated and completed tasks project correctly in the shared calendar',async()=>{
 const task=await add({dueAt:null});let events=await listSchedule(user._id);assert.equal(events[0].taskId,task._id);assert.equal(events[0].historyId,undefined);assert.equal(events[0].time,null);
 assert.equal((await reminders()).unreadCount,0);await changeTask(user._id,task._id,{completed:true,version:0});assert.equal((await listSchedule(user._id)).length,0);assert.equal((await listTasks(user._id)).tasks.length,1);
});
test('read, snooze and cancellation reuse reminder rules without duplicates',async()=>{
 const task=await add();assert.equal((await reminders()).unreadCount,1);
 await act(task,'snooze');await act(task,'snooze');assert.equal((await reminders()).reminders[0].status,'snoozed');
 assert.equal((await listReminders(user._id,now+600000)).unreadCount,1);
 await act(task,'read');assert.equal((await reminders()).unreadCount,0);
 await assert.rejects(act(task,'snooze'),status(409));await act(task,'cancel');assert.equal((await reminders()).reminders[0].status,'cancelled');
 assert.equal((await listSchedule(user._id)).length,1);
});
test('rescheduling A-B-A invalidates handled reminders and stale task actions',async()=>{
 const task=await add();await act(task,'read');await changeTask(user._id,task._id,{dueAt:at(40),version:0});
 await assert.rejects(act(task,'read'),status(409));await changeTask(user._id,task._id,{dueAt:at(30),version:1});
 assert.equal((await reminders()).reminders[0].revision,2);assert.equal((await reminders()).unreadCount,1);
 await changeTask(user._id,task._id,{notes:'Metadata only',version:2});assert.equal((await reminders()).reminders[0].revision,2);
});
test('completion, deletion, clearing and opt-out stop alerts; reopening creates a fresh occurrence',async()=>{
 const task=await add();await act(task,'read');await changeTask(user._id,task._id,{completed:true,version:0});assert.equal((await reminders()).reminders.length,0);
 await assert.rejects(act(task,'read',1),status(409));await changeTask(user._id,task._id,{completed:false,version:1});assert.equal((await reminders()).unreadCount,1);
 await changeTask(user._id,task._id,{dueAt:null,version:2});assert.equal((await reminders()).reminders.length,0);
 await changeTask(user._id,task._id,{dueAt:at(30),reminderEnabled:false,version:3});assert.equal((await reminders()).reminders.length,0);
 await changeTask(user._id,task._id,{reminderEnabled:true,version:4});assert.equal((await reminders()).unreadCount,1);
 await changeTask(user._id,task._id,{version:5},true);assert.equal((await reminders()).reminders.length,0);assert.deepEqual((await listTasks(user._id)).tasks,[]);
});
test('archiving pauses tasks and reminders; deleting the application removes its tasks',async()=>{
 const task=await add();await archiveJob(user._id,job._id,true);assert.equal((await listTasks(user._id)).tasks[0].archived,true);assert.equal((await listSchedule(user._id)).length,0);assert.equal((await reminders()).reminders.length,0);
 await archiveJob(user._id,job._id,false);assert.equal((await reminders()).unreadCount,1);assert.equal((await reminders()).reminders[0].revision,0);
 await deleteJob(user._id,job._id);assert.equal(await FollowUpTask.countDocuments({_id:task._id}),0);
});
test('explicit tasks remain active at Offer/Rejected; deadline and global settings govern alerts',async()=>{
 await add({dueAt:at(60)});await updateJob(user._id,job._id,{status:'offer'});assert.equal((await reminders()).unreadCount,1);
 assert.equal((await listReminders(user._id,now-1)).unreadCount,0);assert.equal((await listReminders(user._id,now+3600000)).reminders.length,0);
 await saveReminderSettings(user._id,{enabled:false});assert.equal((await reminders()).reminders.length,0);
});
test('task APIs authenticate before connecting and bound JSON, origin, method and rate',async()=>{
 const request=(method='POST',data=body(),headers={})=>new Request('https://example.test/api/tasks',{method,headers:{'content-type':'application/json',...headers},...(method!=='GET'&&{body:JSON.stringify(data)})});
 let connects=0;const handler=(owner=user._id,limit=async()=>true)=>createTaskHandler({authenticate:async()=>owner,connect:async()=>{connects++;},limit});
 assert.equal((await handler(null)(request())).status,401);assert.equal(connects,0);
 assert.equal((await handler()(request('POST',body(),{origin:'https://evil.test'}))).status,403);
 assert.equal((await handler()(request('POST',{notes:'x'.repeat(21000)}))).status,413);
 assert.equal((await handler()(request('PUT'))).status,405);
 assert.equal((await handler(user._id,async()=>false)(request())).status,429);
 const result=await handler()(request());assert.equal(result.status,200);assert.equal(result.headers.get('cache-control'),'private, no-store');
 const id=(await result.json()).task._id;assert.equal((await handler(other._id)(request('DELETE',{version:0}),{params:{id}})).status,404);
});

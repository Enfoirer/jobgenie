import { createHash } from 'node:crypto';
import FollowUpTask from '../models/FollowUpTask.js';
import Job from '../models/Job.js';
import { jobError, withUserMutation } from '../jobs/jobMutations.js';
import { parseEmailDate } from '../pipeline/emailValidation.js';

const validId = value => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
function fields(body, create) {
  const allowed = create ? ['jobId','title','notes','dueAt','reminderEnabled','requestId'] : ['title','notes','dueAt','reminderEnabled','completed','version'];
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !allowed.includes(k))) jobError('Unsupported task field');
  const data = {};
  for (const [key,max] of [['title',200],['notes',4000]]) if (Object.hasOwn(body,key)) {
    if (typeof body[key] !== 'string' || body[key].length > max || (key === 'title' && !body[key].trim())) jobError(`Invalid task ${key}`);
    data[key] = body[key].trim();
  }
  if (create && !data.title) jobError('Task title is required');
  if (Object.hasOwn(body,'dueAt')) {
    data.dueAt = body.dueAt === null ? null : parseEmailDate(body.dueAt);
    if (body.dueAt !== null && (!data.dueAt || data.dueAt.getUTCFullYear() < 2000 || data.dueAt.getUTCFullYear() > 2100)) jobError('Choose a valid task deadline with a time zone');
  }
  for (const key of ['reminderEnabled','completed']) if (Object.hasOwn(body,key)) {
    if (typeof body[key] !== 'boolean') jobError(`Invalid task ${key}`);
    data[key] = body[key];
  }
  if (create) {
    if (!validId(body.jobId) || typeof body.requestId !== 'string' || !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(body.requestId)) jobError('Invalid task creation request');
    Object.assign(data,{jobId:body.jobId,requestId:body.requestId,notes:data.notes || '',dueAt:data.dueAt || null,reminderEnabled:data.reminderEnabled !== false});
  } else if (!Number.isSafeInteger(body.version) || body.version < 0 || Object.keys(data).length === 0) jobError('A task version and changes are required');
  return data;
}
async function ownedJob(userId,jobId,session) {
  const q = Job.findOne({_id:jobId,userId}); if (session) q.session(session);
  const job = await q.lean(); if (!job) jobError('Application not found',404); return job;
}
function present(task,job) {
  const {_id,jobId,title,notes,dueAt,reminderEnabled,completedAt,version,createdAt,updatedAt} = task;
  return {_id:String(_id),jobId:String(jobId),title,notes,dueAt,reminderEnabled,completedAt,version,createdAt,updatedAt,
    company:job.company,position:job.position,archived:!!job.archivedAt};
}
export async function listTasks(userId,jobId) {
  if (jobId !== undefined && !validId(jobId)) jobError('Invalid application ID');
  if (jobId) await ownedJob(userId,jobId);
  const jobs = await Job.find({userId,...(jobId && {_id:jobId})}).lean();
  const map = new Map(jobs.map(j=>[String(j._id),j]));
  const tasks = await FollowUpTask.find({userId,deletedAt:null,jobId:{$in:jobs.map(j=>j._id)}}).sort({createdAt:1,_id:1}).lean();
  return {tasks:tasks.map(t=>present(t,map.get(String(t.jobId))))};
}
export async function createTask(userId,body) {
  const data = fields(body,true), creationHash = createHash('sha256').update(JSON.stringify(data)).digest('hex');
  return withUserMutation(userId,async session=>{
    const job = await ownedJob(userId,data.jobId,session);
    const existing = await FollowUpTask.findOne({userId,requestId:data.requestId}).session(session).lean();
    if (existing) {
      if (existing.deletedAt || existing.creationHash !== creationHash) jobError('This task creation request has already been used',409);
      return {task:present(existing,job)};
    }
    const [task] = await FollowUpTask.create([{...data,userId,creationHash}],{session});
    return {task:present(task.toObject(),job)};
  });
}
export async function changeTask(userId,taskId,body,remove=false) {
  if (!validId(taskId)) jobError('Invalid task ID');
  const data = remove ? {} : fields(body,false);
  if (remove && (!body || Object.keys(body).some(k=>k!=='version') || !Number.isSafeInteger(body.version) || body.version<0)) jobError('A task version is required');
  return withUserMutation(userId,async session=>{
    const task = await FollowUpTask.findOne({_id:taskId,userId,deletedAt:null}).session(session);
    if (!task) jobError('Task not found',404);
    const job = await ownedJob(userId,task.jobId,session);
    if (task.version !== body.version) jobError('This task changed. Refresh before saving again.',409);
    const occurrenceChanged = remove || (Object.hasOwn(data,'dueAt') && (task.dueAt?.getTime()??null)!==(data.dueAt?.getTime()??null))
      || (Object.hasOwn(data,'reminderEnabled') && data.reminderEnabled!==task.reminderEnabled)
      || (Object.hasOwn(data,'completed') && data.completed!==!!task.completedAt);
    if (occurrenceChanged) { task.reminderRevision++; task.set('reminderState',undefined); }
    if (remove) task.deletedAt = new Date();
    else {
      const {completed,...editable}=data; Object.assign(task,editable);
      if (completed !== undefined && completed!==!!task.completedAt) task.completedAt=completed?new Date():null;
    }
    task.version++; await task.save({session});
    return remove ? {success:true} : {task:present(task.toObject(),job)};
  });
}
export function projectTask(task,job) {
  if (!job || job.archivedAt || task.deletedAt || task.completedAt) return [];
  return [{id:`${task._id}:task`,taskId:String(task._id),jobId:String(job._id),company:job.company,position:job.position,
    applicationStatus:job.status,kind:'task',time:task.dueAt?new Date(task.dueAt).toISOString():null,label:task.title,
    history:{reminderRevision:{task:task.reminderRevision},reminderState:{task:task.reminderState}},reminderEnabled:task.reminderEnabled}];
}
export async function taskSchedule(userId) {
  const jobs=await Job.find({userId,archivedAt:null}).lean();const map=new Map(jobs.map(j=>[String(j._id),j]));
  const tasks=await FollowUpTask.find({userId,jobId:{$in:jobs.map(j=>j._id)},deletedAt:null,completedAt:null}).lean();
  return tasks.flatMap(t=>projectTask(t,map.get(String(t.jobId))));
}

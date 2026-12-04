import mongoose from 'mongoose';
import Job from '../models/Job.js';
import StatusHistory from '../models/StatusHistory.js';
import FollowUpTask from '../models/FollowUpTask.js';
import { csvBuilder, exportError } from './csv.js';

const fields = {
  applications: { _id: 1, company: 1, position: 1, location: 1, status: 1, applicationSource: 1, jobUrl: 1, notes: 1, dateApplied: 1, createdAt: 1, archivedAt: 1 },
  history: { _id: 1, application: 1, status: 1, interviewStage: 1, notes: 1, statusApplied: 1, date: 1, scheduledTime: 1, deadline: 1, createdAt: 1,
    'source.provider': 1, 'source.eventType': 1, 'source.receivedAt': 1 },
  tasks: { _id: 1, application: 1, title: 1, notes: 1, dueAt: 1, completedAt: 1, reminderEnabled: 1, createdAt: 1, updatedAt: 1 },
};
export async function exportData(userId, options) {
  const { kind, timeZone, jobId } = options;
  if (!mongoose.isValidObjectId(userId) || !Object.hasOwn(fields, kind)) exportError('Invalid export request');
  const owner = new mongoose.Types.ObjectId(String(userId));
  return mongoose.connection.transaction(async session => {
    if (jobId && !await Job.exists({ _id: jobId, userId }).session(session)) exportError('Application not found', 404);
    const filter = { userId: owner, ...(jobId && { [kind === 'applications' ? '_id' : 'jobId']: new mongoose.Types.ObjectId(jobId) }) };
    const model = { applications: Job, history: StatusHistory, tasks: FollowUpTask }[kind];
    const pipeline = [{ $match: { ...filter, ...(kind !== 'applications' && { deletedAt: null }) } }];
    if (kind !== 'applications') pipeline.push({ $lookup: { from: Job.collection.name, let: { parent: '$jobId', owner: '$userId' }, pipeline: [
      { $match: { $expr: { $and: [{ $eq: ['$_id', '$$parent'] }, { $eq: ['$userId', '$$owner'] }] } } },
      { $project: { _id: 1, company: 1, position: 1 } },
    ], as: 'application' } }, { $unwind: '$application' });
    pipeline.push({ $sort: { _id: 1 } }, { $project: fields[kind] });
    const cursor = model.aggregate(pipeline).session(session).option({ maxTimeMS: 15000 }).cursor({ batchSize: 50 });
    const csv = csvBuilder(kind, timeZone);
    try { for await (const row of cursor) csv.append(row); }
    finally { await cursor.close(); }
    return csv.finish();
  }, { readConcern: { level: 'snapshot' }, readPreference: 'primary' });
}

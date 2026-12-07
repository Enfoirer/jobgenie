import bcrypt from 'bcrypt';
import User from '../models/User.js';
import Job from '../models/Job.js';
import StatusHistory from '../models/StatusHistory.js';
import FollowUpTask from '../models/FollowUpTask.js';
import UploadedFile from '../models/UploadedFile.js';
import JobDocument from '../models/JobDocument.js';
import MailAccount from '../models/MailAccount.js';
import ProcessedEmail from '../models/ProcessedEmail.js';
import PendingItem from '../models/PendingItem.js';
import OAuthAttempt from '../models/OAuthAttempt.js';
import NativeOAuthAttempt from '../models/NativeOAuthAttempt.js';
import PushDevice from '../models/PushDevice.js';
import PushDelivery from '../models/PushDelivery.js';
import ProductFeedback from '../models/ProductFeedback.js';
import FeedbackProfile from '../models/FeedbackProfile.js';
import { withUserMutation, jobError } from '../jobs/jobMutations.js';

export const accountDataModels = [Job, StatusHistory, FollowUpTask, UploadedFile, JobDocument, MailAccount,
  ProcessedEmail, PendingItem, OAuthAttempt, NativeOAuthAttempt, PushDevice, PushDelivery, ProductFeedback];

export function validateDeletion(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || Object.keys(body).some(key => !['password', 'confirmation'].includes(key))
    || body.confirmation !== 'DELETE' || typeof body.password !== 'string' || !body.password
    || Buffer.byteLength(body.password, 'utf8') > 72) jobError('Enter your current password and type DELETE to confirm.');
}
export async function deleteAccount(identity, body) {
  validateDeletion(body);
  const user = await User.findById(identity.userId).lean();
  if (!user || (user.authVersion || 0) !== (identity.authVersion || 0)) jobError('Sign in again.', 401);
  if (!await bcrypt.compare(body.password, user.password)) jobError('Current password is incorrect.', 403);
  return withUserMutation(identity.userId, async session => {
    // Recheck the credential snapshot after password hashing and lock contention.
    // A password reset or competing deletion invalidates this confirmation.
    const current = await User.findById(identity.userId).session(session).lean();
    if (!current || current.password !== user.password || (current.authVersion || 0) !== (identity.authVersion || 0)) jobError('Account credentials changed. Sign in again.', 409);
    for (const model of accountDataModels) await model.deleteMany({ userId: identity.userId }, { session });
    await FeedbackProfile.deleteOne({ _id: identity.userId }, { session });
    await User.deleteOne({ _id: identity.userId }, { session });
    return { deleted: true };
  });
}

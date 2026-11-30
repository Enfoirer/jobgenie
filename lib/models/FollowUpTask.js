import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, required: true },
  jobId: { type: mongoose.Schema.Types.ObjectId, required: true },
  title: { type: String, required: true },
  notes: { type: String, default: '' },
  dueAt: { type: Date, default: null },
  reminderEnabled: { type: Boolean, default: true },
  completedAt: { type: Date, default: null },
  deletedAt: { type: Date, default: null },
  version: { type: Number, default: 0 },
  reminderRevision: { type: Number, default: 0 },
  reminderState: { status: String, snoozedUntil: Date, updatedAt: Date },
  requestId: { type: String, required: true },
  creationHash: { type: String, required: true },
}, { timestamps: true, versionKey: false });
schema.index({ userId: 1, requestId: 1 }, { unique: true });
schema.index({ userId: 1, jobId: 1, deletedAt: 1 });
export default mongoose.models.FollowUpTask || mongoose.model('FollowUpTask', schema);

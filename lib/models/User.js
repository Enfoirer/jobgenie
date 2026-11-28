// lib/models/User.js
import mongoose from 'mongoose';

const OnboardingSchema = new mongoose.Schema({
  outcome: { type: String, enum: ['completed', 'skipped'], required: true },
  finishedAt: { type: Date, required: true },
}, { _id: false });

const UserSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [false, 'Please provide a name'],
    trim: true,
    default: 'User'
  },
  email: {
    type: String,
    required: [true, 'Please provide an email'],
    unique: true,
    trim: true,
    lowercase: true,
  },
  password: {
    type: String,
    required: [true, 'Please provide a password'],
    minlength: [4, 'Password should be at least 4 characters long']
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  authVersion: { type: Number, default: 0 },
  role: { type: String, enum: ['user', 'admin'], default: 'user' },
  webOnboarding: {
    type: OnboardingSchema,
    default: undefined,
  },
  iosOnboarding: {
    type: OnboardingSchema,
    default: undefined,
  },
  passwordResetHash: { type: String, select: false },
  passwordResetExpiresAt: { type: Date, select: false },
  passwordResetRequestedAt: { type: Date, select: false },
  mailEventVersion: { type: Number, default: 0 },
  reminderSettings: {
    enabled: { type: Boolean, default: true },
    leadMinutes: { type: Number, enum: [15, 30, 60, 1440], default: 60 },
  },
  // Sync mode for mail agent
  syncMode: {
    type: String,
    enum: ['auto', 'semi', 'strict'],
    default: 'semi'
  },
  autoThreshold: {
    type: Number,
    default: 0.7
  }
});

// This is important for Next.js to prevent duplicate model errors
const User = mongoose.models.User || mongoose.model('User', UserSchema);

export default User;

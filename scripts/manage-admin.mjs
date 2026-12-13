import mongoose from 'mongoose';
import User from '../lib/models/User.js';
import { normalizeEmail } from '../lib/auth/validation.js';
const [action, rawEmail, ...extra] = process.argv.slice(2);
if (!['grant', 'revoke', 'status'].includes(action) || !rawEmail || extra.length || !process.env.MONGODB_URI) {
  console.error('Usage: npm run admin:manage -- grant|revoke|status account@example.com (requires MONGODB_URI)');
  process.exitCode = 1;
} else {
  try {
    const email = normalizeEmail(rawEmail);
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000, autoIndex: false, autoCreate: false });
    if (action !== 'status') {
      const result = await User.updateOne({ email }, { $set: { role: action === 'grant' ? 'admin' : 'user' } });
      if (!result.matchedCount) throw new Error('Account not found');
    }
    const account = await User.findOne({ email }).select('role').lean();
    if (!account || (action !== 'status' && account.role !== (action === 'grant' ? 'admin' : 'user'))) throw new Error('Role not verified');
    console.log(`Administrator access: ${account.role === 'admin' ? 'enabled' : 'disabled'}.`);
  } catch { console.error('Unable to update administrator role. Check the account and database configuration.'); process.exitCode = 1; }
  finally { await mongoose.disconnect(); }
}

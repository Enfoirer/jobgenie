import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import dbConnect from '@/lib/mongodb';
import { observeRoute } from '@/lib/monitoring/server';
import { createAccountDeletionHandler } from '@/lib/account/routeHandler';

const DELETE = observeRoute(createAccountDeletionHandler({ connect: dbConnect, authenticate: async () => {
  const session = await getServerSession(authOptions);
  return session?.user?.id ? { userId: session.user.id, authVersion: session.user.authVersion } : null;
} }), '/api/account');
export { DELETE };

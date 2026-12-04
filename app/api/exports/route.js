import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import dbConnect from '@/lib/mongodb';
import { observeRoute } from '@/lib/monitoring/server';
import { createExportHandler } from '@/lib/exports/routeHandler';
export const dynamic = 'force-dynamic';
const GET = observeRoute(createExportHandler({ authenticate: async () => (await getServerSession(authOptions))?.user?.id, connect: dbConnect }), '/api/exports');
export { GET };

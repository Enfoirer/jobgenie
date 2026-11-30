import { observeRoute } from '@/lib/monitoring/server';
import { taskHandler } from '@/lib/tasks/handlers';
export const dynamic='force-dynamic';
const PATCH=observeRoute(taskHandler,'/api/tasks/[id]'),DELETE=observeRoute(taskHandler,'/api/tasks/[id]');
export {PATCH,DELETE};

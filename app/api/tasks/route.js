import { observeRoute } from '@/lib/monitoring/server';
import { taskHandler } from '@/lib/tasks/handlers';
export const dynamic='force-dynamic';
const GET=observeRoute(taskHandler,'/api/tasks'),POST=observeRoute(taskHandler,'/api/tasks');
export {GET,POST};

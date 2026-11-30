import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import dbConnect from '@/lib/mongodb';
import FollowUpTask from '../models/FollowUpTask';
import { createTaskHandler } from './routeHandler';
export const taskHandler=createTaskHandler({authenticate:async()=>(await getServerSession(authOptions))?.user?.id,
  connect:async()=>{await dbConnect();await FollowUpTask.init();}});

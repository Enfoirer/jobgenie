import { isSameOriginRequest } from '../auth/requestOrigin.js';
import { consumeAuthLimit } from '../auth/rateLimit.js';
import { jobError } from '../jobs/jobMutations.js';
import { noteFailure } from '../monitoring/server.js';
import { listTasks,createTask,changeTask } from './tasks.js';

export function createTaskHandler({authenticate,connect,limit=consumeAuthLimit}) {
  return async (request,context={})=>{
    const headers={'Cache-Control':'private, no-store'};
    try {
      const userId=await authenticate();if(!userId)jobError('Not authenticated',401);
      const {id}=await(context.params||{});
      if (!(id?['PATCH','DELETE']:['GET','POST']).includes(request.method))jobError('Method not allowed',405);
      let body;
      if(request.method!=='GET') {
        if(!isSameOriginRequest(request))jobError('Invalid origin',403);
        if(!request.headers.get('content-type')?.startsWith('application/json'))jobError('JSON required',415);
        const reader=request.body?.getReader();if(!reader)jobError('Invalid body');let size=0;const chunks=[];
        try {while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>20000){await reader.cancel();jobError('Request too large',413);}chunks.push(Buffer.from(value));}}
        finally{reader.releaseLock();}
        try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{jobError('Invalid JSON');}
      }
      await connect();
      if(request.method!=='GET'&&!await limit(`tasks:${userId}`,60,60000))jobError('Too many requests',429);
      const result=request.method==='GET'?await listTasks(userId,new URL(request.url).searchParams.get('jobId')??undefined)
        :request.method==='POST'?await createTask(userId,body):await changeTask(userId,id,body,request.method==='DELETE');
      return Response.json(result,{headers});
    }catch(error){noteFailure(error);const status=[400,401,403,404,405,409,413,415,429].includes(error.status)?error.status:503;
      return Response.json({error:status===503?'Tasks are temporarily unavailable. Please retry.':error.message},{status,headers:{...headers,...(status===429&&{'Retry-After':'60'})}});}
  };
}

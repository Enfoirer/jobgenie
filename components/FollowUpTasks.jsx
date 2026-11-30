'use client';

import { useCallback,useEffect,useRef,useState } from 'react';

const display = value => new Date(value).toLocaleString([], {dateStyle:'medium',timeStyle:'short'});
const inputTime = value => { if(!value)return '';const date=new Date(value);return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16); };
const changed = () => window.dispatchEvent(new Event('jobgenie:schedule-changed'));

export default function FollowUpTasks({jobId}) {
  const [rows,setRows]=useState([]),[jobs,setJobs]=useState([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[filter,setFilter]=useState('open'),[draft,setDraft]=useState(null),[deleting,setDeleting]=useState(null);
  const active=useRef(null),generation=useRef(0),requestId=useRef(null);
  const refresh=useCallback(async()=>{
    active.current?.abort();const controller=new AbortController();active.current=controller;setLoading(true);
    try {
      const responses=await Promise.all([fetch(`/api/tasks${jobId?`?jobId=${jobId}`:''}`,{cache:'no-store',signal:controller.signal}),
        ...(jobId?[]:[fetch('/api/jobs',{cache:'no-store',signal:controller.signal})])]);
      const results=await Promise.all(responses.map(r=>r.json()));
      if(responses.some(r=>!r.ok))throw new Error('Unable to load follow-up tasks or applications. Please retry.');
      if(!controller.signal.aborted){setRows(results[0].tasks);if(!jobId)setJobs(results[1].jobs);setError('');}
    }catch(e){if(!controller.signal.aborted)setError(e.message);}finally{if(!controller.signal.aborted)setLoading(false);}
  },[jobId]);
  useEffect(()=>{
    const lifetime=++generation.current;setRows([]);setDraft(null);setDeleting(null);setBusy(false);refresh();
    const visible=()=>{if(document.visibilityState==='visible')refresh();};const timer=setInterval(visible,30000);
    window.addEventListener('focus',visible);window.addEventListener('jobgenie:schedule-changed',visible);
    return()=>{generation.current=lifetime+1;active.current?.abort();clearInterval(timer);window.removeEventListener('focus',visible);window.removeEventListener('jobgenie:schedule-changed',visible);};
  },[refresh]);
  const open=(task)=>{setError('');requestId.current=crypto.randomUUID();setDraft(task?{...task,due:inputTime(task.dueAt)}:{jobId:jobId||'',title:'',notes:'',due:'',reminderEnabled:true});};
  useEffect(()=>{ if(jobId)return;const edit=e=>{const task=rows.find(t=>t._id===e.detail);if(task){requestId.current=crypto.randomUUID();setDraft({...task,due:inputTime(task.dueAt)});}};window.addEventListener('jobgenie:edit-task',edit);return()=>window.removeEventListener('jobgenie:edit-task',edit);},[rows,jobId]);
  const mutate=async(id,method,body)=>{
    const response=await fetch(id?`/api/tasks/${id}`:'/api/tasks',{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const result=await response.json();if(!response.ok)throw new Error(result.error||'Unable to save task. Refresh before retrying.');return result;
  };
  const run=async(operation,after)=>{
    if(busy)return;const current=generation.current;setBusy(true);setError('');
    try{await operation();if(current!==generation.current)return;after?.();changed();await refresh();}
    catch(e){if(current===generation.current){setError(e.message);}}
    finally{if(current===generation.current)setBusy(false);}
  };
  const save=event=>{event.preventDefault();if(!draft)return;
    const body={title:draft.title,notes:draft.notes,dueAt:draft.due?(draft._id&&draft.due===inputTime(draft.dueAt)?draft.dueAt:new Date(draft.due).toISOString()):null,reminderEnabled:draft.reminderEnabled,
      ...(draft._id?{version:draft.version}:{jobId:draft.jobId,requestId:requestId.current})};
    run(()=>mutate(draft._id,draft._id?'PATCH':'POST',body),()=>setDraft(null));
  };
  const visible=rows.filter(t=>filter==='completed'?!!t.completedAt:!t.completedAt && (filter==='open'||(filter==='unscheduled'?!t.dueAt:!!t.dueAt && new Date(t.dueAt)<new Date())));
  return <section aria-labelledby={`tasks-title-${jobId||'all'}`} data-follow-up-tasks className="space-y-4 rounded-lg border bg-white p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 id={`tasks-title-${jobId||'all'}`} className="text-xl font-semibold">Follow-up tasks</h2>
      <p className="mt-1 text-sm text-gray-600">Contact HR, complete an assessment or prepare for an interview. Completing a task keeps application status unchanged.</p></div>
      <div className="flex gap-3"><button disabled={busy} onClick={()=>open()} className="min-h-11 rounded bg-blue-600 px-3 py-2 text-white disabled:opacity-50">Add task</button>
        <button disabled={busy||loading} onClick={refresh} className="min-h-11 rounded border px-3 py-2">Refresh tasks</button></div></div>
    {error&&<p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{error} If another device changed the task, close the editor, refresh and reopen it. After a connection error, retry the same draft or refresh to check whether it was saved.</p>}
    {draft&&<form onSubmit={save} data-task-editor className="space-y-3 rounded border bg-gray-50 p-4">
      <h3 className="font-semibold">{draft._id?'Edit task':'New task'}</h3><fieldset disabled={busy} className="space-y-3">
        {!jobId&&!draft._id&&<label className="block text-sm">Application<select required name="taskJob" value={draft.jobId} onChange={e=>setDraft({...draft,jobId:e.target.value})} className="mt-1 block w-full rounded border-gray-300"><option value="">Choose an application</option>{jobs.map(j=><option key={j._id} value={j._id}>{j.company} — {j.position}{j.archivedAt?' (Archived)':''}</option>)}</select></label>}
        <label className="block text-sm">Task title<input required maxLength={200} name="taskTitle" value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})} className="mt-1 block w-full rounded border-gray-300" /></label>
        <label className="block text-sm">Notes<textarea maxLength={4000} name="taskNotes" value={draft.notes} onChange={e=>setDraft({...draft,notes:e.target.value})} className="mt-1 block w-full rounded border-gray-300" /></label>
        <label className="block text-sm">Deadline (optional, local time)<input type="datetime-local" min={inputTime("2000-01-01T00:00:00Z")} max={inputTime("2100-12-31T23:59:59Z")} name="taskDue" value={draft.due} onChange={e=>setDraft({...draft,due:e.target.value})} className="mt-1 block max-w-full rounded border-gray-300" /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="taskReminder" checked={draft.reminderEnabled} onChange={e=>setDraft({...draft,reminderEnabled:e.target.checked})}/>Remind me before the deadline</label>
        <p className="text-xs text-gray-600">Uses your reminder lead time. Missing or past deadlines do not notify. Completing or deleting stops reminders; reopening or rescheduling starts a new occurrence. Archived applications pause reminders.</p>
        <div className="flex gap-3"><button type="submit" className="min-h-11 rounded bg-blue-600 px-4 py-2 text-white">{busy?'Saving...':'Save task'}</button><button type="button" onClick={()=>setDraft(null)} className="min-h-11 rounded border px-4 py-2">Cancel task editing</button></div>
      </fieldset></form>}
    <label className="block text-sm">Show tasks<select name="taskFilter" value={filter} onChange={e=>setFilter(e.target.value)} className="ml-3 rounded border-gray-300"><option value="open">Open</option><option value="overdue">Overdue</option><option value="unscheduled">Needs a deadline</option><option value="completed">Completed</option></select></label>
    {loading&&<p role="status" className="text-sm text-gray-600">Loading tasks...</p>}
    {!loading&&!error&&visible.length===0&&<p className="text-sm text-gray-600">No tasks in this view. Add a follow-up task or choose another filter.</p>}
    <ul className="divide-y">{visible.map(task=><li key={task._id} data-task-id={task._id} className="space-y-2 py-4">
      <h3 className="break-words font-semibold">{task.title}</h3><p className="break-words text-sm">{task.company} — {task.position}{task.archived?' · Archived application':''}</p>
      <p className="text-sm">{task.completedAt?`Completed ${display(task.completedAt)}`:task.dueAt?`Due ${display(task.dueAt)}${new Date(task.dueAt)<new Date()?' · Overdue':''}`:'Deadline not set'}</p>
      {task.notes&&<p className="whitespace-pre-wrap break-words text-sm text-gray-600">{task.notes}</p>}
      <div className="flex flex-wrap gap-3 text-sm"><button disabled={busy} onClick={()=>run(()=>mutate(task._id,'PATCH',{version:task.version,completed:!task.completedAt}))} className="min-h-11 rounded border px-3 py-2">{task.completedAt?'Reopen task':'Complete task'}</button>
        <button disabled={busy} onClick={()=>open(task)} className="min-h-11 rounded border px-3 py-2">Edit task</button><button disabled={busy} onClick={()=>setDeleting(task)} className="min-h-11 rounded border px-3 py-2 text-red-700">Delete task</button></div>
      {deleting?._id===task._id&&<div role="group" aria-label="Confirm task deletion" className="rounded bg-red-50 p-3"><p className="text-sm">Delete this task and stop its reminders?</p><button disabled={busy} onClick={()=>run(()=>mutate(task._id,'DELETE',{version:task.version}),()=>setDeleting(null))} className="min-h-11 px-3 text-red-700">Confirm delete task</button><button disabled={busy} onClick={()=>setDeleting(null)} className="min-h-11 px-3">Keep task</button></div>}
    </li>)}</ul>
  </section>;
}

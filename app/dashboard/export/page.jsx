'use client';

import { useEffect, useRef, useState } from 'react';

const kinds = [['applications', 'Applications'], ['history', 'Status history'], ['tasks', 'Follow-up tasks']];
export default function ExportPage() {
  const [zone, setZone] = useState('UTC'), [localZone, setLocalZone] = useState('UTC');
  const [jobs, setJobs] = useState([]), [jobId, setJobId] = useState('');
  const [loading, setLoading] = useState(true), [busy, setBusy] = useState(null), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const controller = useRef(null), jobController = useRef(null), urls = useRef(new Set()), lifecycle = useRef(0);
  const loadJobs = async () => {
    jobController.current?.abort(); const request = new AbortController(); jobController.current = request; setLoading(true);
    try {
      const response = await fetch('/api/jobs', { cache: 'no-store', signal: request.signal });
      if (!response.ok) throw new Error('Unable to load applications. You can still export all data, or retry.');
      const result = await response.json();
      if (!request.signal.aborted) { setJobs(result.jobs); setError(''); }
    } catch (failure) { if (!request.signal.aborted) setError(failure.message); }
    finally { if (!request.signal.aborted) setLoading(false); }
  };
  useEffect(() => {
    const current = ++lifecycle.current, created = urls.current;
    const local = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; setLocalZone(local); setZone(local); loadJobs();
    return () => { lifecycle.current = current + 1; controller.current?.abort(); jobController.current?.abort(); created.forEach(url => URL.revokeObjectURL(url)); created.clear(); };
  }, []);
  const download = async kind => {
    if (busy) return;
    const current = lifecycle.current, request = new AbortController(); controller.current = request;
    setBusy(kind); setError(''); setNotice('');
    try {
      const query = new URLSearchParams({ kind, timeZone: zone, ...(jobId && { jobId }) });
      const response = await fetch(`/api/exports?${query}`, { cache: 'no-store', signal: request.signal });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(response.status === 401 ? 'Please sign in again before exporting.' : result.error || 'Unable to export data. Please retry.');
      }
      if (response.headers.get('content-type')?.split(';')[0] !== 'text/csv') throw new Error('The server did not return a CSV file. Please retry.');
      const data = new Uint8Array(await response.arrayBuffer());
      if (data.length > 4 * 1024 * 1024 || data[0] !== 239 || data[1] !== 187 || data[2] !== 191) throw new Error('The export file is invalid or too large. Please retry.');
      if (request.signal.aborted || current !== lifecycle.current) return;
      const value = response.headers.get('content-disposition')?.match(/filename="(jobgenie-(?:applications|history|tasks)-[0-9TZ]+\.csv)"/)?.[1];
      if (!value?.startsWith(`jobgenie-${kind}-`)) throw new Error('The export filename is invalid. Please retry.');
      const url = URL.createObjectURL(new Blob([data], { type: 'text/csv;charset=utf-8' })); urls.current.add(url);
      const link = document.createElement('a'); link.href = url; link.download = value; document.body.appendChild(link); link.click(); link.remove();
      const created = urls.current; setTimeout(() => { URL.revokeObjectURL(url); created.delete(url); }, 30000);
      setNotice('Download started. Empty datasets contain column headings only.');
    } catch (failure) { if (!request.signal.aborted && current === lifecycle.current) setError(failure.message); }
    finally { if (current === lifecycle.current) setBusy(null); }
  };
  return <div className="max-w-3xl space-y-6" data-export-page>
    <div><h1 className="text-2xl font-bold text-gray-900">Export data</h1><p className="mt-2 text-sm text-gray-600">Download your applications, status history and follow-up tasks as separate CSV files for Excel.</p></div>
    <section className="space-y-4 rounded-lg border bg-white p-4 sm:p-6">
      <label className="block text-sm font-medium">Application scope<select name="exportJob" value={jobId} onChange={event => setJobId(event.target.value)} disabled={!!busy} className="mt-2 block w-full rounded border-gray-300">
        <option value="">All applications, including archived</option>{jobs.map(job => <option key={job._id} value={job._id}>{job.company} — {job.position}{job.archivedAt ? ' (Archived)' : ''}</option>)}</select></label>
      {loading && <p className="text-sm text-gray-500">Loading application choices...</p>}
      {!loading && <button disabled={!!busy} onClick={loadJobs} className="min-h-11 rounded border px-3 py-2 text-sm">Refresh application choices</button>}
      <label className="block text-sm font-medium">Time zone<select name="exportZone" value={zone} onChange={event => setZone(event.target.value)} disabled={!!busy} className="mt-2 block max-w-full rounded border-gray-300">
        {[...new Set([localZone, 'UTC'])].map(value => <option key={value} value={value}>{value}</option>)}</select></label>
      <p className="text-sm text-gray-600">Every date includes UTC and the selected local time with its UTC offset. Column headings are English. UTF-8 with BOM preserves Chinese text.</p>
      <div className="flex flex-wrap gap-3">{kinds.map(([kind, label]) => <button key={kind} disabled={!!busy} onClick={() => download(kind)} data-export-kind={kind}
        className="min-h-11 rounded bg-blue-600 px-4 py-2 text-sm text-white disabled:opacity-50">{busy === kind ? 'Preparing CSV...' : `Export ${label} CSV`}</button>)}</div>
      {notice && <p role="status" className="text-sm text-green-700">{notice}</p>}
      {error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    </section>
    <section className="space-y-2 rounded-lg bg-blue-50 p-4 text-sm text-blue-900">
      <p>Includes archived applications and completed tasks. Deleted records and records without an owned application are excluded. Application IDs link the three files.</p>
      <p>Formula-like values and IDs are protected as text using a leading tab inside the quoted CSV cell. The protective tab is part of the exported value.</p>
      <p>Each file supports up to 5,000 rows and 4 MB. Oversized exports fail without truncation; choose a single application to reduce the scope.</p>
      <p>These files contain your private job-search data. Saved copies are managed by you. Attachments, mailbox contents and credentials are excluded.</p>
    </section>
  </div>;
}

'use client';
import { useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import { finishAccountDeletion } from '@/lib/account/browser';

export default function AccountPage() {
  const { data: session } = useSession();
  const [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState('');
  const [confirming, setConfirming] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const operation = useRef(null), owner = session?.user?.id;
  const dialog = useRef(null);
  useEffect(() => () => { operation.current?.abort(); }, [owner]);
  useEffect(() => {
    if (confirming && !dialog.current?.open) dialog.current?.showModal();
    else if (!confirming && dialog.current?.open) dialog.current.close();
  }, [confirming]);
  const submit = async () => {
    if (busy || !owner || confirmation !== 'DELETE' || !password) return;
    const request = new AbortController(); operation.current = request; setBusy(true); setError('');
    try {
      const response = await fetch('/api/account', { method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, confirmation }), signal: request.signal, cache: 'no-store' });
      const data = await response.json();
      if (request.signal.aborted) return;
      if (response.status === 401) { window.location.replace('/login'); return; }
      if (!response.ok || data.deleted !== true) throw new Error(data.error || 'Deletion could not be confirmed. Sign in to check your account before retrying.');
      setPassword(''); setConfirmation(''); finishAccountDeletion(owner);
    } catch (failure) { if (!request.signal.aborted) setError(failure.message || 'Deletion could not be confirmed. Sign in to check your account before retrying.'); }
    finally { if (!request.signal.aborted) { setBusy(false); setConfirming(false); setPassword(''); } }
  };
  return <section className="max-w-2xl space-y-5" data-account-page>
    <h1 className="text-2xl font-bold">Account</h1>
    <p className="text-sm text-gray-600">Signed in as {session?.user?.email}</p>
    <Link href="/dashboard/export" className="inline-block text-blue-700 underline">Export your data before deleting</Link>
    <div className="rounded-lg border border-red-200 bg-white p-4 sm:p-6 space-y-4">
      <h2 className="text-xl font-semibold text-red-800">Delete account permanently</h2>
      <p>This removes your account, applications, status history, follow-up tasks, attachments and saved document versions, mailbox credentials and stored mail, feedback, authorization attempts and notification device bindings. All sessions will stop working.</p>
      <p className="text-sm text-gray-600">This cannot be undone. Your actual Gmail/Outlook messages and copies you previously exported or saved are managed separately. You can also remove JobGenie access in your email provider settings.</p>
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); setError(''); setConfirming(true); }}>
        <label className="block">Current password<input name="currentPassword" type="password" autoComplete="current-password" required maxLength={72} value={password} onChange={event => setPassword(event.target.value)} disabled={busy} className="mt-1 block w-full rounded border-gray-300" /></label>
        <label className="block">Type DELETE to confirm<input name="deleteConfirmation" autoComplete="off" spellCheck={false} value={confirmation} onChange={event => setConfirmation(event.target.value)} disabled={busy} className="mt-1 block w-full rounded border-gray-300" /></label>
        <button type="submit" disabled={!owner || busy || !password || confirmation !== 'DELETE'} className="min-h-11 rounded bg-red-700 px-4 py-2 text-white disabled:opacity-50">Delete account</button>
      </form>
      {error && <p role="alert" className="rounded bg-red-50 p-3 text-red-800">{error}</p>}
    </div>
    <dialog ref={dialog} aria-labelledby="delete-title" onCancel={event => { if (busy) event.preventDefault(); else { setConfirming(false); setPassword(''); } }} className="w-[calc(100%-2rem)] max-w-md space-y-4 rounded-lg bg-white p-6 backdrop:bg-black/40">
        <h2 id="delete-title" className="text-lg font-bold">Permanently delete your account?</h2>
        <p>Your account and its stored data will be deleted. This cannot be undone.</p>
        <div className="flex flex-wrap gap-3">
          <button autoFocus disabled={busy} onClick={() => { setConfirming(false); setPassword(''); }} className="min-h-11 rounded border px-4 py-2">Cancel</button>
          <button disabled={busy} onClick={submit} data-delete-confirm className="min-h-11 rounded bg-red-700 px-4 py-2 text-white">{busy ? 'Deleting...' : 'Delete permanently'}</button>
        </div>
    </dialog>
  </section>;
}

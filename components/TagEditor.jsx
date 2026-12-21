'use client';
import { useState } from 'react';
import { appendTag } from '@/lib/jobs/tags';

export default function TagEditor({ tags, onChange, input, onInput, disabled = false }) {
  const [error, setError] = useState('');
  const add = () => {
    try { onChange(appendTag(tags, input)); onInput(''); setError(''); }
    catch (failure) { setError(failure.message); }
  };
  return <div className="space-y-2" role="group" aria-label="Application tags">
    <label htmlFor="application-tag-input" className="block text-sm font-medium text-gray-700">Tags</label>
    <div className="flex gap-2">
      <input id="application-tag-input" aria-describedby="application-tag-help" value={input} disabled={disabled} maxLength={30}
        onChange={(event) => { onInput(event.target.value); setError(''); }} placeholder="e.g. Referral" className="min-w-0 flex-1 rounded border-gray-300"
        onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); add(); } }} />
      <button type="button" onClick={add} disabled={disabled || !input.trim()} className="min-h-11 rounded border px-3 text-sm">Add tag</button>
    </div>
    <p id="application-tag-help" className="text-xs text-gray-500">Up to 10 tags, 30 characters each. Press Enter or Add tag.</p>
    <div className="flex flex-wrap gap-2">
      {tags.map((tag) => <span key={tag} className="inline-flex max-w-full items-center gap-1 rounded bg-blue-50 pl-2 text-sm text-blue-800">
        <span className="min-w-0 break-words">{tag}</span><button type="button" aria-label={`Remove tag ${tag}`} disabled={disabled}
          onClick={() => onChange(tags.filter((value) => value !== tag))} className="min-h-11 min-w-11 shrink-0">×</button>
      </span>)}
    </div>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </div>;
}

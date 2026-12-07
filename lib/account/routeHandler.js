import { deleteAccount, validateDeletion } from './deletion.js';
import { isSameOriginRequest } from '../auth/requestOrigin.js';
import { consumeAuthLimit } from '../auth/rateLimit.js';
import { jobError } from '../jobs/jobMutations.js';
import { noteFailure } from '../monitoring/server.js';

export function clearAccountCookies(request) {
  const names = new Set(['next-auth.session-token', '__Secure-next-auth.session-token',
    'jobgenie-oauth-google', 'jobgenie-oauth-outlook', '__Host-jobgenie-oauth-google', '__Host-jobgenie-oauth-outlook']);
  for (const part of (request.headers.get('cookie') || '').split(';')) {
    const name = part.trim().split('=')[0];
    if (/^(?:__Secure-)?next-auth\.session-token(?:\.\d{1,3})?$/.test(name)) names.add(name);
  }
  return [...names].map(name => `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${name.startsWith('__') ? '; Secure' : ''}`);
}
export function createAccountDeletionHandler({ authenticate, connect, limit = consumeAuthLimit, remove = deleteAccount }) {
  return async request => {
    const headers = new Headers({ 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    try {
      const identity = await authenticate();
      if (!identity?.userId) jobError('Not authenticated', 401);
      if (request.method !== 'DELETE') jobError('Method not allowed', 405);
      if (!isSameOriginRequest(request)) jobError('Invalid origin', 403);
      if (!request.headers.get('content-type')?.startsWith('application/json')) jobError('JSON required', 415);
      const reader = request.body?.getReader(); if (!reader) jobError('Confirmation is required');
      const chunks = []; let size = 0;
      try {
        while (true) {
          const { done, value } = await reader.read(); if (done) break;
          size += value.length;
          if (size > 2048) { await reader.cancel(); jobError('Request too large', 413); }
          chunks.push(Buffer.from(value));
        }
      } finally { reader.releaseLock(); }
      let body;
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { jobError('Invalid JSON'); }
      validateDeletion(body);
      await connect();
      if (!await limit(`account-delete:${identity.userId}`, 5, 15 * 60000)) jobError('Too many attempts. Retry in 15 minutes.', 429);
      const result = await remove(identity, body);
      for (const cookie of clearAccountCookies(request)) headers.append('Set-Cookie', cookie);
      return Response.json(result, { headers });
    } catch (error) {
      noteFailure(error);
      const status = [400, 401, 403, 405, 409, 413, 415, 429].includes(error.status) ? error.status : 503;
      if (status === 429) headers.set('Retry-After', '900');
      return Response.json({ error: status === 503 ? 'Account deletion could not be confirmed. Sign in to check your account before retrying.' : error.message }, { status, headers });
    }
  };
}

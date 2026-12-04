import { exportData } from './exportData.js';
import { exportOptions, exportError } from './csv.js';
import { isSameOriginRequest } from '../auth/requestOrigin.js';
import { consumeAuthLimit } from '../auth/rateLimit.js';
import { noteFailure } from '../monitoring/server.js';

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-origin' };
export function createExportHandler({ authenticate, connect, limit = consumeAuthLimit, load = exportData, clock = Date.now }) {
  return async request => {
    try {
      const userId = await authenticate(); if (!userId) exportError('Not authenticated', 401);
      if (request.method !== 'GET') exportError('Method not allowed', 405);
      if (!isSameOriginRequest(request)) exportError('Invalid origin', 403);
      const options = exportOptions(new URL(request.url).searchParams);
      await connect();
      if (!await limit(`exports:${userId}`, 12, 60000)) exportError('Too many exports. Please wait a minute and retry.', 429);
      const result = await load(userId, options);
      const stamp = new Date(clock()).toISOString().replace(/[-:.]/g, '');
      return new Response(new Uint8Array(result.data), { headers: { ...headers, 'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="jobgenie-${options.kind}-${stamp}.csv"`,
        'Content-Length': String(result.data.length), 'X-Export-Row-Count': String(result.count),
        'Content-Security-Policy': "sandbox; default-src 'none'; frame-ancestors 'none'" } });
    } catch (error) {
      noteFailure(error);
      const status = [400, 401, 403, 404, 405, 413, 429].includes(error.status) ? error.status : 503;
      return Response.json({ error: status === 503 ? 'Export is temporarily unavailable. Please retry.' : error.message },
        { status, headers: { ...headers, ...(status === 429 && { 'Retry-After': '60' }) } });
    }
  };
}

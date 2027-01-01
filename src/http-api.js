import { timingSafeEqual } from 'node:crypto';
import { createRun } from './coordinator.js';

const MAX_BODY_BYTES = 64 * 1024;
const json = (status, value, headers = {}) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });

function authorized(request, token) {
  if (!token) return false;
  const header = request.headers.get('authorization') ?? '';
  const match = /^Bearer ([^\s]+)$/.exec(header);
  if (!match) return false;
  const expected = Buffer.from(token);
  const supplied = Buffer.from(match[1]);
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

async function readJson(request) {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) throw Object.assign(new Error('Request body exceeds maximum size'), { status: 413 });
  if (!request.body) throw Object.assign(new Error('Request body is required'), { status: 400 });
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      throw Object.assign(new Error('Request body exceeds maximum size'), { status: 413 });
    }
    chunks.push(value);
  }
  const bytes = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
  try { return JSON.parse(bytes.toString('utf8')); }
  catch { throw Object.assign(new Error('Request body must be valid JSON'), { status: 400 }); }
}

export function createHttpHandler({ store, token }) {
  if (!store || typeof store.createRun !== 'function' || typeof store.getRun !== 'function') throw new TypeError('A compatible run store is required');
  if (typeof token !== 'string' || token.length < 32) throw new TypeError('API token must contain at least 32 characters');

  return async function handle(request) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/health') return json(200, { ok: true, service: 'website-factory-api', storage: store.kind ?? 'custom' });
    if (!authorized(request, token)) return json(401, { error: { code: 'UNAUTHENTICATED', message: 'Bearer token required' } });

    try {
      if (request.method === 'POST' && url.pathname === '/api/runs') {
        const body = await readJson(request);
        const idempotencyKey = request.headers.get('idempotency-key') ?? undefined;
        if (idempotencyKey && (idempotencyKey.length > 200 || /[\r\n]/.test(idempotencyKey))) throw Object.assign(new Error('Invalid Idempotency-Key'), { status: 400 });
        const run = await createRun(store, body, { idempotencyKey });
        return json(202, { id: run.id, state: run.state, statusUrl: `/api/runs/${run.id}` });
      }

      const runMatch = /^\/api\/runs\/([0-9a-f-]{36})$/.exec(url.pathname);
      if (request.method === 'GET' && runMatch) {
        const run = await store.getRun(runMatch[1]);
        return run ? json(200, run) : json(404, { error: { code: 'NOT_FOUND', message: 'Run not found' } });
      }
      const retryMatch = /^\/api\/runs\/([0-9a-f-]{36})\/retry$/.exec(url.pathname);
      if (request.method === 'POST' && retryMatch) {
        const run = await store.retryRun(retryMatch[1]);
        return run ? json(202, run) : json(404, { error: { code: 'NOT_FOUND', message: 'Run not found' } });
      }
      return json(404, { error: { code: 'NOT_FOUND', message: 'Route not found' } });
    } catch (error) {
      const status = error.status ?? (error instanceof TypeError || error instanceof RangeError ? 422 : /idempotency/i.test(error.message) ? 409 : 500);
      const code = status === 413 ? 'PAYLOAD_TOO_LARGE' : status === 400 ? 'BAD_REQUEST' : status === 409 ? 'CONFLICT' : status === 422 ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR';
      return json(status, { error: { code, message: status >= 500 ? 'Internal server error' : error.message } });
    }
  };
}

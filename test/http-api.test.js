import test from 'node:test';
import assert from 'node:assert/strict';
import { createHttpHandler } from '../src/http-api.js';
import { MemoryRunStore } from '../src/memory-run-store.js';

async function request(handler, path, { method = 'GET', token, body } = {}) {
  const headers = new Headers();
  if (token) headers.set('authorization', `Bearer ${token}`);
  if (body !== undefined) headers.set('content-type', 'application/json');
  const req = new Request(`http://localhost${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return handler(req);
}

test('health is public while API routes require bearer auth', async () => {
  const handler = createHttpHandler({ store: new MemoryRunStore(), token: 'x'.repeat(40) });
  assert.equal((await request(handler, '/health')).status, 200);
  assert.equal((await request(handler, '/api/runs', { method: 'POST', body: {} })).status, 401);
});

test('authenticated caller can create and retrieve a run', async () => {
  const token = 't'.repeat(40);
  const handler = createHttpHandler({ store: new MemoryRunStore(), token });
  const created = await request(handler, '/api/runs', { method: 'POST', token, body: { name: 'Site', brief: 'Build a site' } });
  assert.equal(created.status, 202);
  const data = await created.json();
  const fetched = await request(handler, `/api/runs/${data.id}`, { token });
  assert.equal(fetched.status, 200);
  assert.equal((await fetched.json()).id, data.id);
});

test('API rejects invalid JSON contracts and unknown runs consistently', async () => {
  const token = 't'.repeat(40);
  const handler = createHttpHandler({ store: new MemoryRunStore(), token });
  const invalid = await request(handler, '/api/runs', { method: 'POST', token, body: { name: '', brief: '' } });
  assert.equal(invalid.status, 422);
  const missing = await request(handler, `/api/runs/${'0'.repeat(36)}`, { token });
  assert.equal(missing.status, 404);
});

test('API replays matching idempotency keys and rejects changed payloads', async () => {
  const token = 't'.repeat(40);
  const handler = createHttpHandler({ store: new MemoryRunStore(), token });
  const make = (brief) => new Request('http://localhost/api/runs', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'idempotency-key': 'same-intent' },
    body: JSON.stringify({ name: 'Site', brief })
  });
  const first = await handler(make('Build a site'));
  const duplicate = await handler(make('Build a site'));
  const changed = await handler(make('Different site'));
  assert.equal(first.status, 202);
  assert.equal(duplicate.status, 202);
  assert.equal((await first.json()).id, (await duplicate.json()).id);
  assert.equal(changed.status, 409);
});

test('API rejects oversized request bodies before parsing JSON', async () => {
  const token = 't'.repeat(40);
  const handler = createHttpHandler({ store: new MemoryRunStore(), token });
  const body = JSON.stringify({ name: 'Site', brief: 'x'.repeat(70 * 1024) });
  const response = await handler(new Request('http://localhost/api/runs', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body
  }));
  assert.equal(response.status, 413);
});

test('API rejects malformed JSON with a consistent error envelope', async () => {
  const token = 't'.repeat(40);
  const handler = createHttpHandler({ store: new MemoryRunStore(), token });
  const response = await handler(new Request('http://localhost/api/runs', {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: '{'
  }));
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'BAD_REQUEST');
});

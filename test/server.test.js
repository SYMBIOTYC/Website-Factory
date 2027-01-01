import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server.js';

test('server requires explicit local-memory mode', () => {
  const previous = process.env.WEBSITE_FACTORY_ALLOW_MEMORY_STORE;
  delete process.env.WEBSITE_FACTORY_ALLOW_MEMORY_STORE;
  assert.throws(() => startServer({ port: 0, token: 't'.repeat(40) }), /local-only memory store/);
  if (previous !== undefined) process.env.WEBSITE_FACTORY_ALLOW_MEMORY_STORE = previous;
});

test('server exposes health and authenticated API over HTTP', async (t) => {
  const previous = process.env.WEBSITE_FACTORY_ALLOW_MEMORY_STORE;
  process.env.WEBSITE_FACTORY_ALLOW_MEMORY_STORE = 'true';
  const server = startServer({ port: 0, token: 't'.repeat(40) });
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (previous === undefined) delete process.env.WEBSITE_FACTORY_ALLOW_MEMORY_STORE;
    else process.env.WEBSITE_FACTORY_ALLOW_MEMORY_STORE = previous;
  });
  const address = server.address();
  const base = `http://127.0.0.1:${address.port}`;
  const health = await fetch(`${base}/health`);
  const unauthorized = await fetch(`${base}/api/runs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  const authorized = await fetch(`${base}/api/runs`, { method: 'POST', headers: { authorization: `Bearer ${'t'.repeat(40)}`, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Site', brief: 'Build a site' }) });
  assert.equal(health.status, 200);
  assert.equal(unauthorized.status, 401);
  assert.equal(authorized.status, 202);
});

test('health reports the selected storage adapter', async (t) => {
  const previous = process.env.WEBSITE_FACTORY_ALLOW_MEMORY_STORE;
  process.env.WEBSITE_FACTORY_ALLOW_MEMORY_STORE = 'true';
  const server = startServer({ port: 0, token: 't'.repeat(40) });
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    if (previous === undefined) delete process.env.WEBSITE_FACTORY_ALLOW_MEMORY_STORE;
    else process.env.WEBSITE_FACTORY_ALLOW_MEMORY_STORE = previous;
  });
  const response = await fetch(`http://127.0.0.1:${server.address().port}/health`);
  assert.equal((await response.json()).storage, 'memory');
});

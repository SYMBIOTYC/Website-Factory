import test from 'node:test';
import assert from 'node:assert/strict';
import { createConfiguredRunStore } from '../src/store-factory.js';
import { MemoryRunStore } from '../src/memory-run-store.js';
import { SupabaseRunStore } from '../src/supabase-run-store.js';

const key = 'k'.repeat(40);

test('configured store selects Supabase when both durable credentials exist', () => {
  const store = createConfiguredRunStore({
    WEBSITE_FACTORY_SUPABASE_URL: 'https://factory.supabase.co',
    WEBSITE_FACTORY_SUPABASE_SERVICE_ROLE_KEY: key
  });
  assert.ok(store instanceof SupabaseRunStore);
  assert.equal(store.kind, 'supabase');
});

test('configured store rejects partial Supabase configuration instead of falling back to memory', () => {
  assert.throws(() => createConfiguredRunStore({
    WEBSITE_FACTORY_SUPABASE_URL: 'https://factory.supabase.co',
    WEBSITE_FACTORY_ALLOW_MEMORY_STORE: 'true'
  }), /must be configured together/i);
});

test('memory store is available only with an explicit local development flag', () => {
  assert.ok(createConfiguredRunStore({ WEBSITE_FACTORY_ALLOW_MEMORY_STORE: 'true' }) instanceof MemoryRunStore);
  assert.throws(() => createConfiguredRunStore({}), /durable Supabase store/i);
});

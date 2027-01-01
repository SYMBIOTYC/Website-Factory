import { MemoryRunStore } from './memory-run-store.js';
import { SupabaseRunStore } from './supabase-run-store.js';

export function createConfiguredRunStore(env = process.env, options = {}) {
  const url = env.WEBSITE_FACTORY_SUPABASE_URL;
  const serviceRoleKey = env.WEBSITE_FACTORY_SUPABASE_SERVICE_ROLE_KEY;
  const hasUrl = typeof url === 'string' && url.trim().length > 0;
  const hasKey = typeof serviceRoleKey === 'string' && serviceRoleKey.length > 0;

  if (hasUrl !== hasKey) throw new Error('Both WEBSITE_FACTORY_SUPABASE_URL and WEBSITE_FACTORY_SUPABASE_SERVICE_ROLE_KEY must be configured together');
  if (hasUrl && hasKey) return new SupabaseRunStore({ url, serviceRoleKey, ...options });
  if (env.WEBSITE_FACTORY_ALLOW_MEMORY_STORE === 'true') return new MemoryRunStore();
  throw new Error('Configure a durable Supabase store, or explicitly enable the local-only memory store');
}

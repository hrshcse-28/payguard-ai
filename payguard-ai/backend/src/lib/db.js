import { config } from '../config.js';

// Service-role client (Supabase) or the local file-backed store (LOCAL_MODE).
// Server-side only. Every query MUST be scoped by merchant_id.
let client;
if (config.localMode) {
  const { createLocalStore } = await import('./localDb.js');
  client = createLocalStore({ dir: config.dataDir, publicUrl: config.publicApiUrl });
  console.log(`[db] LOCAL MODE: data stored in ${config.dataDir} (demo/dev only, not for production)`);
} else {
  const { createClient } = await import('@supabase/supabase-js');
  client = createClient(config.supabase.url, config.supabase.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
export const db = client;

/** Unwrap a Supabase result, throwing on error. */
export function must(result, what = 'Database query') {
  if (result.error) {
    const err = new Error(`${what} failed: ${result.error.message}`);
    err.status = 500;
    err.code = result.error.code;
    throw err;
  }
  return result.data;
}

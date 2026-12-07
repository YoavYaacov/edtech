import { createClient } from '@supabase/supabase-js';
import { demoUserId, isDemoActive } from '../demo/demoMode';

// Demo mode (preview hosts + ?demo=1 only): the real client library, but every request is answered in memory.
const demo = isDemoActive();
const url = demo ? 'https://demo.invalid' : import.meta.env.VITE_SUPABASE_URL;
const anonKey = demo ? 'demo' : import.meta.env.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(url && anonKey);

// Captured BEFORE the client consumes the URL, so the set-password page
// can detect error redirects such as an expired invite link.
export const initialUrlHash = typeof window !== 'undefined' ? window.location.hash : '';

function demoOptions() {
  const DEMO_USER_ID = demoUserId();
  const user = { id: DEMO_USER_ID, aud: 'authenticated', role: 'authenticated', email: 'demo@example.invalid' };
  const b64 = (o) => btoa(JSON.stringify(o)).replace(/=+$/, '');
  const session = JSON.stringify({ access_token: `${b64({ alg: 'none' })}.${b64({ sub: DEMO_USER_ID, role: 'authenticated', exp: 4102444800 })}.x`,
    refresh_token: 'demo', expires_at: 4102444800, expires_in: 3600, token_type: 'bearer', user });
  const mem = { 'sb-demo-auth-token': session };
  return {
    auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'sb-demo-auth-token',
      storage: { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; }, removeItem: (k) => { delete mem[k]; } } },
    // the demo backend is a separate chunk, fetched only in demo mode
    global: { fetch: (...a) => import('../demo/demoFetch').then((m) => m.demoFetch(...a)) },
  };
}

// Only the public anon key is used in the browser. All authorization is
// enforced by Row Level Security in Postgres.
export const supabase = isSupabaseConfigured
  ? createClient(url, anonKey, demo ? demoOptions() : {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

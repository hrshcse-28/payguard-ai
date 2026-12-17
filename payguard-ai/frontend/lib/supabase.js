import { createClient } from '@supabase/supabase-js';

export const LOCAL_MODE = process.env.NEXT_PUBLIC_LOCAL_MODE === 'true';
const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
const KEY = 'payguard_local_session';

// ---- Local mode: accounts live on this computer (backend LOCAL_MODE). Same interface as Supabase Auth. ----
const listeners = new Set();
const read = () => {
  try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; }
};
const write = (session) => {
  try { session ? localStorage.setItem(KEY, JSON.stringify(session)) : localStorage.removeItem(KEY); } catch { /* storage blocked */ }
  listeners.forEach((fn) => fn(session ? 'SIGNED_IN' : 'SIGNED_OUT', session));
};

async function localCall(path, body, token) {
  try {
    const res = await fetch(`${API}/api/local-auth/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body || {}),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = Array.isArray(json.details) ? json.details.map((d) => d.message).join('; ') : '';
      return { error: new Error([json.error, detail].filter(Boolean).join(': ') || 'Request failed') };
    }
    return { session: json.session };
  } catch {
    return { error: new Error('Cannot reach the backend. Is it running on ' + API + '?') };
  }
}

const localClient = {
  auth: {
    async getSession() {
      return { data: { session: typeof window === 'undefined' ? null : read() } };
    },
    onAuthStateChange(cb) {
      listeners.add(cb);
      return { data: { subscription: { unsubscribe: () => listeners.delete(cb) } } };
    },
    async signInWithPassword({ email, password }) {
      const out = await localCall('login', { email, password });
      if (out.error) return { data: { session: null }, error: out.error };
      write(out.session);
      return { data: { session: out.session }, error: null };
    },
    async signUp({ email, password, options }) {
      const out = await localCall('register', { email, password, businessName: options?.data?.business_name || undefined });
      if (out.error) return { data: { session: null, user: null }, error: out.error };
      write(out.session);
      return { data: { session: out.session, user: out.session.user }, error: null };
    },
    // Google Identity Services gives the browser a signed ID token; the backend verifies it.
    async signInWithGoogle(credential) {
      const out = await localCall('google', { credential });
      if (out.error) return { data: { session: null }, error: out.error };
      write(out.session);
      return { data: { session: out.session }, error: null };
    },
    async signOut() {
      const s = read();
      if (s) await localCall('logout', {}, s.access_token);
      write(null);
      return { error: null };
    },
  },
};

// ---- Normal mode: Supabase (public ANON key only; RLS protects direct access). ----
export const supabase = LOCAL_MODE
  ? localClient
  : createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://localhost:54321',
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'missing-anon-key'
    );

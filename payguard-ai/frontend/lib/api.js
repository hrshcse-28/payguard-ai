import { supabase } from './supabase';

const BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

/** Authenticated call to the PayGuard backend. `body` may be a plain object or FormData. */
export async function api(path, { method = 'GET', body } = {}) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 401 && typeof window !== 'undefined') {
    await supabase.auth.signOut();
    window.location.href = '/login';
  }
  if (!res.ok) {
    const detail = Array.isArray(json.details) ? json.details.map((d) => d.message).join('; ') : '';
    throw new ApiError(res.status, [json.error || `Request failed (${res.status})`, detail].filter(Boolean).join(': '), json.details);
  }
  return json;
}

/** Downloads a CSV export through the authenticated API (a plain <a href> can't send the token). */
export async function downloadCsv(path, filename) {
  const { data } = await supabase.auth.getSession();
  const res = await fetch(`${BASE}/api${path}`, { headers: { Authorization: `Bearer ${data.session?.access_token || ''}` } });
  if (!res.ok) throw new ApiError(res.status, `Export failed (${res.status})`);
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

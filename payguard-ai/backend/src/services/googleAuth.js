// Verifies a Google Sign-In ID token (the "credential" from Google Identity Services).
// No third-party library: the RS256 signature is checked with node:crypto against Google's published
// public keys (JWKS), then issuer, audience (YOUR client ID), expiry and verified-email are enforced.
import { createPublicKey, verify } from 'node:crypto';

const CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const SKEW_SECONDS = 60;

export class GoogleAuthError extends Error {
  constructor(message) {
    super(message);
    this.status = 401;
    this.expose = true; // safe to show to the client
  }
}

const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

export function createGoogleVerifier({ clientId, fetchImpl = fetch, now = () => Date.now() }) {
  let cache = { keys: [], expires: 0 };

  async function loadKeys(force = false) {
    if (!force && cache.keys.length && now() < cache.expires) return cache.keys;
    const res = await fetchImpl(CERTS_URL, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new GoogleAuthError('Could not reach Google to verify the sign-in. Please try again.');
    const body = await res.json();
    const maxAge = Number(/max-age=(\d+)/.exec(res.headers?.get?.('cache-control') || '')?.[1] || 3600);
    cache = { keys: body.keys || [], expires: now() + maxAge * 1000 };
    return cache.keys;
  }

  /** Returns { sub, email, name, picture } for a valid token, otherwise throws GoogleAuthError. */
  return async function verifyGoogleIdToken(idToken) {
    if (!clientId) throw new GoogleAuthError('Google sign-in is not configured');
    if (typeof idToken !== 'string' || idToken.length > 4096) throw new GoogleAuthError('Invalid Google credential');
    const parts = idToken.split('.');
    if (parts.length !== 3) throw new GoogleAuthError('Invalid Google credential');

    let header;
    let payload;
    try {
      header = decode(parts[0]);
      payload = decode(parts[1]);
    } catch {
      throw new GoogleAuthError('Invalid Google credential');
    }
    if (header.alg !== 'RS256' || !header.kid) throw new GoogleAuthError('Invalid Google credential'); // rejects alg:none / HS256 tricks

    let jwk = (await loadKeys()).find((k) => k.kid === header.kid);
    if (!jwk) jwk = (await loadKeys(true)).find((k) => k.kid === header.kid); // keys rotate: refetch once
    if (!jwk) throw new GoogleAuthError('Invalid Google credential');

    const ok = verify('RSA-SHA256', Buffer.from(`${parts[0]}.${parts[1]}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url'));
    if (!ok) throw new GoogleAuthError('Invalid Google credential');

    const nowSec = Math.floor(now() / 1000);
    if (!ISSUERS.includes(payload.iss)) throw new GoogleAuthError('Invalid Google credential');
    if (payload.aud !== clientId) throw new GoogleAuthError('This Google sign-in was issued for a different app');
    if (!(payload.exp > nowSec - SKEW_SECONDS)) throw new GoogleAuthError('Google sign-in expired. Please try again.');
    if (payload.iat && payload.iat > nowSec + SKEW_SECONDS) throw new GoogleAuthError('Invalid Google credential');
    if (!payload.sub || !payload.email) throw new GoogleAuthError('Google did not share an email address');
    if (payload.email_verified !== true && payload.email_verified !== 'true') throw new GoogleAuthError('Your Google email is not verified');

    return { sub: String(payload.sub), email: String(payload.email).toLowerCase(), name: payload.name || null, picture: payload.picture || null };
  };
}

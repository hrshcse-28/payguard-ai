import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { createGoogleVerifier } from '../src/services/googleAuth.js';

const CLIENT = 'my-app.apps.googleusercontent.com';
const NOW = 1_800_000_000_000;
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };

function makeToken(over = {}, { key = privateKey, header = { alg: 'RS256', kid: 'k1', typ: 'JWT' } } = {}) {
  const payload = { iss: 'https://accounts.google.com', aud: CLIENT, sub: '1234567890', email: 'Jane@Gmail.com', email_verified: true, name: 'Jane', iat: NOW / 1000 - 10, exp: NOW / 1000 + 3000, ...over };
  const head = b64(header);
  const body = b64(payload);
  const sig = sign('RSA-SHA256', Buffer.from(`${head}.${body}`), key).toString('base64url');
  return `${head}.${body}.${sig}`;
}

function verifier(keys = [jwk]) {
  let calls = 0;
  const fetchImpl = async () => { calls++; return { ok: true, json: async () => ({ keys }), headers: { get: () => 'public, max-age=3600' } }; };
  const v = createGoogleVerifier({ clientId: CLIENT, fetchImpl, now: () => NOW });
  return { v, calls: () => calls };
}

test('valid token -> normalised identity', async () => {
  const id = await verifier().v(makeToken());
  assert.deepEqual(id, { sub: '1234567890', email: 'jane@gmail.com', name: 'Jane', picture: null });
});

test('rejects wrong audience (token minted for another app)', async () => {
  await assert.rejects(verifier().v(makeToken({ aud: 'evil.apps.googleusercontent.com' })), /different app/);
});

test('rejects expired token, wrong issuer, unverified email, missing email', async () => {
  await assert.rejects(verifier().v(makeToken({ exp: NOW / 1000 - 600 })), /expired/);
  await assert.rejects(verifier().v(makeToken({ iss: 'https://evil.example' })), /Invalid/);
  await assert.rejects(verifier().v(makeToken({ email_verified: false })), /not verified/);
  await assert.rejects(verifier().v(makeToken({ email: undefined })), /email/);
});

test('rejects forged signature, tampered payload, alg none, HS256, garbage', async () => {
  await assert.rejects(verifier().v(makeToken({}, { key: other.privateKey })), /Invalid/);
  const [h, , s] = makeToken().split('.');
  await assert.rejects(verifier().v(`${h}.${b64({ iss: 'accounts.google.com', aud: CLIENT, sub: '1', email: 'admin@x.com', email_verified: true, exp: NOW / 1000 + 999 })}.${s}`), /Invalid/);
  await assert.rejects(verifier().v(`${b64({ alg: 'none', kid: 'k1' })}.${b64({ aud: CLIENT })}.`), /Invalid/);
  await assert.rejects(verifier().v(makeToken({}, { header: { alg: 'HS256', kid: 'k1' } })), /Invalid/);
  for (const bad of ['', 'abc', 'a.b.c', 'x'.repeat(5000), null, 42]) await assert.rejects(verifier().v(bad), /Invalid/);
});

test('unknown key id: refetches once, then rejects; known keys are cached', async () => {
  const { v, calls } = verifier();
  await assert.rejects(v(makeToken({}, { header: { alg: 'RS256', kid: 'rotated' } })), /Invalid/);
  assert.equal(calls(), 2); // initial load + one forced refresh
  await v(makeToken());
  await v(makeToken());
  assert.equal(calls(), 2); // cached after that
});

test('not configured -> clear error', async () => {
  const v = createGoogleVerifier({ clientId: '', fetchImpl: async () => { throw new Error('should not fetch'); } });
  await assert.rejects(v(makeToken()), /not configured/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLocalStore } from '../src/lib/localDb.js';

const fresh = () => createLocalStore({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'pg-')), publicUrl: 'http://x' });

test('insert applies defaults; select/eq/order/limit/range/count work', async () => {
  const db = fresh();
  const { data: u } = await db.from('users').insert({ email: 'a@x.com' }).select().single();
  for (const [i, amt] of [5, 20, 10].entries()) {
    await db.from('transactions').insert({ merchant_id: u.id, paypal_order_id: `O${i}`, amount: amt, status: 'COMPLETED' });
  }
  const { data, count } = await db.from('transactions').select('paypal_order_id,amount,status', { count: 'exact' }).eq('merchant_id', u.id).order('amount', { ascending: false }).range(0, 1);
  assert.deepEqual(data.map((r) => r.amount), [20, 10]);
  assert.equal(count, 3);
  assert.equal(data[0].status, 'COMPLETED');
  const head = await db.from('transactions').select('id', { count: 'exact', head: true }).eq('amount', 10);
  assert.equal(head.count, 1);
  assert.equal(head.data, null);
  const { data: t } = await db.from('transactions').select('*').eq('paypal_order_id', 'O0').single();
  assert.equal(t.currency, 'USD');
  assert.ok(t.id && t.created_at && t.updated_at);
});

test('unique constraints return 23505; single/maybeSingle semantics match Supabase', async () => {
  const db = fresh();
  await db.from('webhook_events').insert({ paypal_event_id: 'E1' });
  const dup = await db.from('webhook_events').insert({ paypal_event_id: 'E1' });
  assert.equal(dup.error.code, '23505');
  assert.equal((await db.from('webhook_events').select('*').eq('paypal_event_id', 'nope').maybeSingle()).data, null);
  assert.ok((await db.from('webhook_events').select('*').eq('paypal_event_id', 'nope').single()).error);
});

test('embedded !inner joins and filters on embedded columns', async () => {
  const db = fresh();
  const { data: u } = await db.from('users').insert({ email: 'a@x.com' }).select().single();
  const mk = async (ref) => (await db.from('payment_evidence').insert({ merchant_id: u.id, extracted_reference: ref, claimant: 'bob' }).select().single()).data;
  const e1 = await mk('REF1');
  const e2 = await mk('REF2');
  await db.from('investigations').insert({ merchant_id: u.id, evidence_id: e1.id, truth_result: 'VERIFIED_MATCH' });
  await db.from('investigations').insert({ merchant_id: u.id, evidence_id: e2.id, truth_result: 'NO_MATCHING_RECORD' });
  const { data } = await db.from('investigations').select('id,truth_result,evidence:payment_evidence!inner(id,extracted_reference)').eq('merchant_id', u.id).eq('evidence.extracted_reference', 'REF2');
  assert.equal(data.length, 1);
  assert.equal(data[0].evidence.id, e2.id);
  assert.equal(data[0].truth_result, 'NO_MATCHING_RECORD');
  const c = await db.from('investigations').select('id,evidence:payment_evidence!inner(id,claimant)', { count: 'exact', head: true }).eq('evidence.claimant', 'bob').neq('evidence_id', e1.id);
  assert.equal(c.count, 1);
});

test('or(), in(), gte/lte, update (+updated_at), upsert ignoreDuplicates, delete', async () => {
  const db = fresh();
  const { data: u } = await db.from('users').insert({ email: 'a@x.com' }).select().single();
  await db.from('transactions').insert({ merchant_id: u.id, paypal_order_id: 'ORD', paypal_capture_id: 'CAP', amount: 1 });
  assert.equal((await db.from('transactions').select('id').or('paypal_capture_id.eq.CAP,paypal_order_id.eq.CAP').limit(1).maybeSingle()).data !== null, true);
  assert.equal((await db.from('transactions').select('id').or('paypal_capture_id.eq.ZZ,paypal_order_id.eq.ZZ').maybeSingle()).data, null);
  const before = (await db.from('transactions').select('updated_at').eq('paypal_order_id', 'ORD').single()).data.updated_at;
  await new Promise((r) => setTimeout(r, 5));
  const { data: upd } = await db.from('transactions').update({ status: 'COMPLETED' }).eq('paypal_order_id', 'ORD').select().single();
  assert.equal(upd.status, 'COMPLETED');
  assert.ok(upd.updated_at > before);
  assert.equal((await db.from('transactions').select('id').in('status', ['COMPLETED', 'X'])).data.length, 1);
  assert.equal((await db.from('transactions').select('id').gte('amount', 2)).data.length, 0);

  const inv = { merchant_id: u.id, investigation_id: null, type: 'T', severity: 'LOW', title: 't', message: 'm' };
  await db.from('alerts').upsert([inv], { onConflict: 'investigation_id,type', ignoreDuplicates: true });
  await db.from('alerts').upsert([inv], { onConflict: 'investigation_id,type', ignoreDuplicates: true });
  // null investigation_id never conflicts (SQL NULL semantics), so real rows are keyed by investigation
  assert.ok((await db.from('alerts').select('id')).data.length >= 1);
  await db.from('transactions').delete().eq('paypal_order_id', 'ORD');
  assert.equal((await db.from('transactions').select('id')).data.length, 0);
});

test('results are copies: mutating returned rows does not change the store', async () => {
  const db = fresh();
  await db.from('users').insert({ email: 'a@x.com' });
  const { data } = await db.from('users').select('*');
  data[0].email = 'hacked';
  assert.equal((await db.from('users').select('email')).data[0].email, 'a@x.com');
});

test('persistence: data survives a restart', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-'));
  const a = createLocalStore({ dir, publicUrl: 'http://x' });
  await a.from('users').insert({ email: 'keep@x.com' });
  a.flush();
  const b = createLocalStore({ dir, publicUrl: 'http://x' });
  assert.equal((await b.from('users').select('email')).data[0].email, 'keep@x.com');
});

test('local auth: register, login, wrong password, duplicate email, sessions, logout', async () => {
  const db = fresh();
  const reg = db.local.register({ email: 'Me@X.com', password: 'correct-horse', businessName: 'Shop' });
  assert.ok(reg.session.access_token);
  assert.equal(db.local.register({ email: 'me@x.com', password: 'whatever12' }).error, 'An account with this email already exists');
  assert.equal(db.local.login({ email: 'me@x.com', password: 'wrong' }).error, 'Invalid email or password');
  assert.equal(db.local.login({ email: 'nobody@x.com', password: 'wrong' }).error, 'Invalid email or password');
  const login = db.local.login({ email: 'ME@x.com', password: 'correct-horse' });
  const { data } = await db.auth.getUser(login.session.access_token);
  assert.equal(data.user.email, 'me@x.com');
  assert.equal((await db.auth.getUser('garbage')).data.user, null);
  db.local.logout(login.session.access_token);
  assert.equal((await db.auth.getUser(login.session.access_token)).data.user, null);
});

test('storage: upload, signed URL resolves, tampered/expired/traversal tokens rejected, no overwrite', async () => {
  const db = fresh();
  const bucket = db.storage.from('payment-evidence');
  assert.equal((await bucket.upload('m1/a.png', Buffer.from('img'))).error, null);
  assert.ok((await bucket.upload('m1/a.png', Buffer.from('again'))).error); // upsert:false behaviour
  assert.ok((await bucket.upload('../escape.png', Buffer.from('x'))).error);
  const { data } = await bucket.createSignedUrl('m1/a.png', 300);
  const token = data.signedUrl.split('/local-files/')[1];
  const hit = db.storage.resolveToken(token);
  assert.equal(hit.mime, 'image/png');
  assert.equal(fs.readFileSync(hit.file, 'utf8'), 'img');
  assert.equal(db.storage.resolveToken(token.slice(0, -2) + 'xx'), null);
  const expired = (await bucket.createSignedUrl('m1/a.png', -1)).data.signedUrl.split('/local-files/')[1];
  assert.equal(db.storage.resolveToken(expired), null);
});

import { DEMO_EMAIL, DEMO_PASSWORD, ensureDemoAccount } from '../src/lib/demoAccount.js';

test('demo account: created once with 3 payments, can log in, idempotent', async () => {
  const db = fresh();
  const first = await ensureDemoAccount(db);
  assert.equal(first.created, true);
  assert.equal(first.refs.length, 3);
  assert.equal((await ensureDemoAccount(db)).created, false);
  assert.equal((await db.from('transactions').select('id')).data.length, 3); // not duplicated
  assert.ok(db.local.login({ email: DEMO_EMAIL, password: DEMO_PASSWORD }).session);
});

test('Google login: creates account, is stable across logins, never links onto a password account', async () => {
  const db = fresh();
  const a = db.local.loginWithGoogle({ sub: 'g-1', email: 'Jane@Gmail.com', name: 'Jane' });
  assert.ok(a.session.access_token);
  const b = db.local.loginWithGoogle({ sub: 'g-1', email: 'jane@gmail.com', name: 'Jane' });
  assert.equal(a.session.user.id, b.session.user.id);
  assert.equal((await db.from('users').select('id')).data.length, 1);
  assert.equal(db.local.login({ email: 'jane@gmail.com', password: 'anything-123' }).error, 'Invalid email or password'); // no password set
  assert.match(db.local.register({ email: 'jane@gmail.com', password: 'password123' }).error, /already exists/);
  db.local.register({ email: 'pw@x.com', password: 'password123' });
  assert.match(db.local.loginWithGoogle({ sub: 'g-2', email: 'pw@x.com', name: 'X' }).error, /password account/);
  assert.equal((await db.auth.getUser(a.session.access_token)).data.user.email, 'jane@gmail.com');
});

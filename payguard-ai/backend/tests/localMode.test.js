// End-to-end: the real investigation pipeline running on the local file database (LOCAL_MODE).
// Requires `npm install` (imports zod/dotenv through the services).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.LOCAL_MODE = 'true';
process.env.LOCAL_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-e2e-'));
delete process.env.GEMINI_API_KEY;

const { db } = await import('../src/lib/db.js');
const { runInvestigation } = await import('../src/services/investigator.js');
const { askAgent } = await import('../src/services/agent.js');

const CAPTURE = 'DEMO1ABCDEFGHJKLM';
const merchant = db.local.register({ email: 'm1@x.com', password: 'password123' }).session.user.id;
const other = db.local.register({ email: 'm2@x.com', password: 'password123' }).session.user.id;

await db.from('transactions').insert({ merchant_id: merchant, paypal_order_id: 'DEMO1ORDERAAAAAA', paypal_capture_id: CAPTURE, amount: 49.99, currency: 'USD', status: 'COMPLETED', raw: { source: 'demo_local' } });

const claim = async (merchantId, fields) =>
  (await db.from('payment_evidence').insert({ merchant_id: merchantId, source: 'manual', claimant: 'jane', ...fields }).select().single()).data;
const alertsFor = async (id) => (await db.from('alerts').select('type,severity').eq('investigation_id', id)).data.map((a) => a.type);
const actionsFor = async (id) => (await db.from('investigation_actions').select('action_type,status,payload').eq('investigation_id', id)).data;

test('Scenario A: matching reference -> Verified Match, proceed, no alerts', async () => {
  const ev = await claim(merchant, { extracted_amount: 49.99, extracted_currency: 'USD', extracted_reference: CAPTURE });
  const { investigation: inv, created } = await runInvestigation(merchant, ev.id);
  assert.equal(created, true);
  assert.equal(inv.truth_result, 'VERIFIED_MATCH');
  assert.equal(inv.risk_score, 0);
  assert.equal(inv.ai_report.recommended_action, 'PROCEED_FULFILLMENT');
  assert.equal(inv.ai_source, 'fallback'); // no Gemini key in this run
  assert.deepEqual(await alertsFor(inv.id), []);
  const acts = await actionsFor(inv.id);
  assert.ok(acts.every((a) => a.status === 'PROPOSED')); // nothing executes without approval
  assert.equal(acts[0].payload.status, 'RESOLVED');
});

test('Scenario B: unknown reference -> No Matching Record, hold, unverified alert, message drafted', async () => {
  const ev = await claim(merchant, { extracted_amount: 49.99, extracted_currency: 'USD', extracted_reference: 'FAKE1234567890ABC' });
  const { investigation: inv } = await runInvestigation(merchant, ev.id);
  assert.equal(inv.truth_result, 'NO_MATCHING_RECORD');
  assert.equal(inv.ai_report.recommended_action, 'HOLD_FULFILLMENT');
  assert.deepEqual(await alertsFor(inv.id), ['UNVERIFIED_CLAIM']);
  assert.ok((await actionsFor(inv.id)).some((a) => a.action_type === 'SEND_CUSTOMER_MESSAGE'));
});

test('Amount mismatch is caught against the trusted record', async () => {
  await db.from('transactions').insert({ merchant_id: merchant, paypal_order_id: 'DEMO1ORDERBBBBBB', paypal_capture_id: 'DEMO1MISMATCH0001', amount: 20, currency: 'USD', status: 'COMPLETED' });
  const ev = await claim(merchant, { extracted_amount: 5, extracted_currency: 'USD', extracted_reference: 'DEMO1MISMATCH0001' });
  const { investigation: inv } = await runInvestigation(merchant, ev.id);
  assert.equal(inv.truth_result, 'AMOUNT_MISMATCH');
  assert.equal(inv.ai_report.recommended_action, 'HOLD_FULFILLMENT');
  assert.ok((await alertsFor(inv.id)).includes('AMOUNT_MISMATCH'));
});

test('Scenario C: reusing a reference -> Duplicate Reference, high alert, manual review', async () => {
  const ev = await claim(merchant, { extracted_amount: 49.99, extracted_currency: 'USD', extracted_reference: CAPTURE });
  const { investigation: inv } = await runInvestigation(merchant, ev.id);
  assert.equal(inv.truth_result, 'DUPLICATE_REFERENCE');
  assert.equal(inv.ai_report.recommended_action, 'MANUAL_REVIEW');
  const types = await alertsFor(inv.id);
  assert.ok(types.includes('DUPLICATE_REFERENCE'));
  assert.ok(inv.risk_score >= 40);
});

test('running a claim twice is idempotent (one investigation per evidence)', async () => {
  const ev = await claim(merchant, { extracted_amount: 1, extracted_currency: 'USD', extracted_reference: 'NOREC0000000001' });
  const a = await runInvestigation(merchant, ev.id);
  const b = await runInvestigation(merchant, ev.id);
  assert.equal(b.created, false);
  assert.equal(a.investigation.id, b.investigation.id);
});

test('tenant isolation: another merchant cannot investigate or see these records', async () => {
  const ev = await claim(merchant, { extracted_amount: 2, extracted_currency: 'USD', extracted_reference: 'ISO000000000002' });
  await assert.rejects(runInvestigation(other, ev.id), /not found/i);
  // Other merchant claiming the first merchant's capture ID must NOT match their records.
  const theirs = await claim(other, { extracted_amount: 49.99, extracted_currency: 'USD', extracted_reference: CAPTURE });
  const { investigation: inv } = await runInvestigation(other, theirs.id);
  assert.equal(inv.truth_result, 'NO_MATCHING_RECORD');
});

test('assistant works without Gemini (recorded summary) and logs the turn', async () => {
  const ev = await claim(merchant, { extracted_amount: 3, extracted_currency: 'USD', extracted_reference: 'CHAT00000000003' });
  const { investigation: inv } = await runInvestigation(merchant, ev.id);
  const out = await askAgent({ merchantId: merchant, investigationId: inv.id, question: 'Why is this unverified?' });
  assert.equal(out.source, 'fallback');
  assert.match(out.answer, /No Matching Record/);
  assert.equal(await askAgent({ merchantId: other, investigationId: inv.id, question: 'x' }), null); // not theirs
  assert.ok((await actionsFor(inv.id)).some((a) => a.action_type === 'CHAT_TURN'));
});

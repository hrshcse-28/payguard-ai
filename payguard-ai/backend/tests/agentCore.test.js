import test from 'node:test';
import assert from 'node:assert/strict';
import { recommendAction, suggestedStatus, ACTION_TYPES } from '../src/services/recommend.js';
import { validateActionPayload } from '../src/services/actionRules.js';
import { buildAlerts } from '../src/services/alertRules.js';
import { calculateRisk } from '../src/services/riskEngine.js';
import { decideTruth, TRUTH } from '../src/services/truthDecision.js';
import { buildPacket, fallbackReport, findUngrounded, sanitizeReport } from '../src/services/reportCore.js';
import { analyzeScamText } from '../src/services/scamAnalyzer.js';

const record = { status: 'COMPLETED', amount: 49.99, currency: 'USD', paypal_order_id: 'ORDER123ABC', paypal_capture_id: 'CAPTURE9X8Y7Z6W5V' };

function scenario(claim, rec, duplicates = []) {
  const truth = { ...decideTruth({ claim, record: rec, duplicates }), claim, record: rec, recordSource: rec ? 'database' : null, duplicates };
  const risk = calculateRisk({ truthResult: truth.result, flags: truth.flags, history: {} });
  return { truth, risk, action: recommendAction(truth.result) };
}

test('Scenario A: verified payment -> proceed, low risk, no alerts', () => {
  const s = scenario({ amount: 49.99, currency: 'USD', reference: 'CAPTURE9X8Y7Z6W5V' }, record);
  assert.equal(s.truth.result, TRUTH.VERIFIED_MATCH);
  assert.equal(s.action, 'PROCEED_FULFILLMENT');
  assert.equal(buildAlerts({ truthResult: s.truth.result, risk: s.risk }).length, 0);
});

test('Scenario B: fabricated screenshot (no record) -> hold fulfilment, unverified alert, score not inflated', () => {
  const s = scenario({ amount: 49.99, currency: 'USD', reference: 'FAKE1234567890ABC' }, null);
  assert.equal(s.truth.result, TRUTH.NO_MATCHING_RECORD);
  assert.equal(s.action, 'HOLD_FULFILLMENT');
  assert.equal(s.risk.score, 0); // missing record is not evidence of fraud
  assert.deepEqual(buildAlerts({ truthResult: s.truth.result, risk: s.risk }).map((a) => a.type), ['UNVERIFIED_CLAIM']);
});

test('Scenario C: duplicate reference -> manual review, high-severity alert', () => {
  const s = scenario({ amount: 49.99, currency: 'USD', reference: 'CAPTURE9X8Y7Z6W5V' }, record, [{ via: 'reference' }]);
  assert.equal(s.truth.result, TRUTH.DUPLICATE_REFERENCE);
  assert.equal(s.action, 'MANUAL_REVIEW');
  assert.equal(suggestedStatus(s.action), 'UNDER_REVIEW');
  const alerts = buildAlerts({ truthResult: s.truth.result, risk: s.risk });
  assert.ok(alerts.some((a) => a.type === 'DUPLICATE_REFERENCE' && a.severity === 'HIGH'));
});

test('action allow-list rejects refunds, cancellations and unknown types', () => {
  for (const type of ['REFUND', 'CANCEL_PAYMENT', 'BLOCK_PAYMENT', 'CAPTURE', 'anything']) {
    assert.throws(() => validateActionPayload(type, {}), /not permitted/);
  }
  assert.throws(() => validateActionPayload(ACTION_TYPES.SET_STATUS, { status: 'REFUNDED' }), /Invalid status/);
  assert.equal(validateActionPayload(ACTION_TYPES.SET_STATUS, { status: 'ON_HOLD' }).status, 'ON_HOLD');
  assert.throws(() => validateActionPayload(ACTION_TYPES.SEND_CUSTOMER_MESSAGE, { message: '  ' }), /empty/);
});

test('grounding check flags invented IDs and amounts, accepts packet values', () => {
  const s = scenario({ amount: 49.99, currency: 'USD', reference: 'CAPTURE9X8Y7Z6W5V' }, record);
  const packet = buildPacket({ evidence: { source: 'manual' }, truth: s.truth, risk: s.risk, recommendedAction: s.action });
  const good = fallbackReport({ truth: s.truth, risk: s.risk, recommendedAction: s.action });
  assert.deepEqual(findUngrounded(good, packet), []);
  const bad = { ...good, summary: 'Payment 99.95 USD with id ZZ99YY88XX77WW66 was found.' };
  const flagged = findUngrounded(bad, packet);
  assert.ok(flagged.includes('99.95') && flagged.includes('ZZ99YY88XX77WW66'));
});

test('sanitizeReport rejects malformed AI output and clips lists', () => {
  assert.throws(() => sanitizeReport({ nope: true }));
  const r = sanitizeReport({ summary: 's', verified_facts: ['a', 5, 'b'], suspected_risks: 'x' });
  assert.deepEqual(r.verified_facts, ['a', 'b']);
  assert.deepEqual(r.suspected_risks, []);
});

test('scam analyzer flags phishing cues, never presents a verdict', () => {
  const r = analyzeScamText('URGENT: your account has been suspended. Verify your account at http://paypal-secure.xyz/login or bit.ly/abc now');
  assert.equal(r.level, 'HIGH');
  assert.ok(r.urls.length === 2 && r.urls.every((u) => u.issues.length > 0));
  assert.match(r.disclaimer, /not a definitive/);
  assert.equal(analyzeScamText('Hi, thanks for the order, shipping tomorrow').level, 'LOW');
});

import { toCsv, csvCell } from '../src/services/csv.js';
import { buildActivity } from '../src/services/activity.js';

test('CSV neutralises spreadsheet formulas and escapes quotes/commas', () => {
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell('+1 555'), "'+1 555");
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell(null), '');
  const out = toCsv([{ header: 'Name', value: 'n' }, { header: 'Amt', value: (r) => r.a }], [{ n: '@evil', a: 5 }]);
  assert.equal(out, "Name,Amt\r\n'@evil,5\r\n");
});

test('activity buckets per day, covers empty days, ignores out-of-range and bad dates', () => {
  const now = new Date('2026-11-14T10:00:00Z');
  const a = buildActivity({ now, days: 3, payments: ['2026-11-14T01:00:00Z', '2026-11-14T23:00:00Z', '2026-11-01T00:00:00Z', 'garbage'], claims: ['2026-11-12T05:00:00Z'] });
  assert.deepEqual(a, [
    { date: '2026-11-12', payments: 0, claims: 1 },
    { date: '2026-11-13', payments: 0, claims: 0 },
    { date: '2026-11-14', payments: 2, claims: 0 },
  ]);
});

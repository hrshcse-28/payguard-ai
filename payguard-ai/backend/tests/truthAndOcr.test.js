import test from 'node:test';
import assert from 'node:assert/strict';
import { decideTruth, TRUTH } from '../src/services/truthDecision.js';
import { parsePaymentText } from '../src/services/ocrParser.js';

const record = { status: 'COMPLETED', amount: 49.99, currency: 'USD' };
const claim = { amount: 49.99, currency: 'USD', reference: '5TY05013RG002845M', timestamp: null };

test('verified match', () => {
  assert.equal(decideTruth({ claim, record }).result, TRUTH.VERIFIED_MATCH);
});

test('amount mismatch', () => {
  const d = decideTruth({ claim: { ...claim, amount: 99 }, record });
  assert.equal(d.result, TRUTH.AMOUNT_MISMATCH);
  assert.equal(d.flags.amountMismatch, true);
});

test('currency mismatch', () => {
  assert.equal(decideTruth({ claim: { ...claim, currency: 'EUR' }, record }).result, TRUTH.CURRENCY_MISMATCH);
});

test('both mismatching is conflicting -> manual review', () => {
  assert.equal(decideTruth({ claim: { ...claim, amount: 1, currency: 'EUR' }, record }).result, TRUTH.MANUAL_REVIEW_REQUIRED);
});

test('reference with no record -> no matching record (not fraud)', () => {
  assert.equal(decideTruth({ claim, record: null }).result, TRUTH.NO_MATCHING_RECORD);
});

test('nothing extracted -> insufficient evidence', () => {
  const d = decideTruth({ claim: { amount: null, currency: null, reference: null, timestamp: null }, record: null });
  assert.equal(d.result, TRUTH.INSUFFICIENT_EVIDENCE);
});

test('duplicate reference wins even when payment is real', () => {
  const d = decideTruth({ claim, record, duplicates: [{ investigationId: 'x' }] });
  assert.equal(d.result, TRUTH.DUPLICATE_REFERENCE);
  assert.equal(d.flags.duplicate, true);
});

test('pending payment is never verified', () => {
  assert.equal(decideTruth({ claim, record: { ...record, status: 'PENDING' } }).result, TRUTH.MANUAL_REVIEW_REQUIRED);
});

test('every result keeps its supporting checks', () => {
  assert.ok(decideTruth({ claim, record }).checks.length >= 4);
});

test('OCR parser extracts fields from typical receipt text', () => {
  const text = 'PayPal\nYou sent $1,249.50 USD\nTransaction ID: 5TY05013RG002845M\nNov 12, 2026 10:15 AM';
  const p = parsePaymentText(text);
  assert.equal(p.amount, 1249.5);
  assert.equal(p.currency, 'USD');
  assert.equal(p.reference, '5TY05013RG002845M');
  assert.ok(p.timestamp);
});

test('OCR parser returns nulls on garbage', () => {
  assert.deepEqual(parsePaymentText('hello world'), { amount: null, currency: null, reference: null, timestamp: null });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateRisk, classify, RULES_VERSION } from '../src/services/riskEngine.js';

const base = { truthResult: 'VERIFIED_MATCH', flags: {}, history: {} };

test('clean verified claim scores 0 / LOW', () => {
  const r = calculateRisk(base);
  assert.equal(r.score, 0);
  assert.equal(r.level, 'LOW');
  assert.equal(r.rulesVersion, RULES_VERSION);
});

test('rule points follow the PRD table', () => {
  assert.equal(calculateRisk({ ...base, flags: { duplicate: true } }).score, 40);
  assert.equal(calculateRisk({ ...base, flags: { amountMismatch: true } }).score, 30);
  assert.equal(calculateRisk({ ...base, flags: { currencyMismatch: true } }).score, 20);
  assert.equal(calculateRisk({ ...base, history: { priorUnverifiedClaims: 1 } }).score, 20);
  assert.equal(calculateRisk({ ...base, history: { claimsLast24h: 3 } }).score, 15);
});

test('score is capped at 100', () => {
  const r = calculateRisk({
    truthResult: 'DUPLICATE_REFERENCE',
    flags: { duplicate: true, amountMismatch: true, currencyMismatch: true },
    history: { priorUnverifiedClaims: 2, claimsLast24h: 5 },
  });
  assert.equal(r.score, 100); // 40+30+20+20+15 = 125 -> 100
  assert.equal(r.level, 'HIGH');
});

test('classification boundaries', () => {
  assert.equal(classify(29), 'LOW');
  assert.equal(classify(30), 'MEDIUM');
  assert.equal(classify(59), 'MEDIUM');
  assert.equal(classify(60), 'HIGH');
});

test('missing record is informational and adds no points', () => {
  const r = calculateRisk({ truthResult: 'NO_MATCHING_RECORD', flags: {}, history: {} });
  assert.equal(r.score, 0);
  assert.ok(r.factors.some((f) => f.id === 'NO_MATCHING_RECORD' && f.points === 0));
});

test('scoring is reproducible', () => {
  const input = { truthResult: 'AMOUNT_MISMATCH', flags: { amountMismatch: true }, history: { claimsLast24h: 4 } };
  assert.deepEqual(calculateRisk(input), calculateRisk(input));
});

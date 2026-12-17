// Deterministic, rule-based risk scoring (no I/O, no AI).
// Same inputs + same RULES_VERSION => same score. Scores are indicators for human review,
// NOT fraud probabilities. Missing information never adds points.

export const RULES_VERSION = '1.0.0';
export const MAX_SCORE = 100;

export const RULES = [
  { id: 'DUPLICATE_REFERENCE', label: 'Duplicate payment reference', points: 40, applies: (i) => i.flags.duplicate === true },
  { id: 'AMOUNT_MISMATCH', label: 'Amount mismatch', points: 30, applies: (i) => i.flags.amountMismatch === true },
  { id: 'REPEATED_SUSPICIOUS_CLAIM', label: 'Repeated suspicious claim', points: 20, applies: (i) => i.history.priorUnverifiedClaims >= 1 },
  { id: 'CURRENCY_MISMATCH', label: 'Currency mismatch', points: 20, applies: (i) => i.flags.currencyMismatch === true },
  { id: 'UNUSUAL_FREQUENCY', label: 'Unusual transaction frequency', points: 15, applies: (i) => i.history.claimsLast24h >= 3 },
  // Informational only (0 points): a missing record is not evidence of fraud.
  { id: 'NO_MATCHING_RECORD', label: 'No matching PayPal record (informational)', points: 0, applies: (i) => i.truthResult === 'NO_MATCHING_RECORD' },
];

export function classify(score) {
  if (score >= 60) return 'HIGH';
  if (score >= 30) return 'MEDIUM';
  return 'LOW';
}

/**
 * @param input { truthResult, flags:{duplicate,amountMismatch,currencyMismatch}, history:{priorUnverifiedClaims, claimsLast24h} }
 */
export function calculateRisk(input) {
  const inputs = {
    truthResult: input.truthResult ?? null,
    flags: {
      duplicate: Boolean(input.flags?.duplicate),
      amountMismatch: Boolean(input.flags?.amountMismatch),
      currencyMismatch: Boolean(input.flags?.currencyMismatch),
    },
    history: {
      priorUnverifiedClaims: Number(input.history?.priorUnverifiedClaims || 0),
      claimsLast24h: Number(input.history?.claimsLast24h || 0),
    },
  };

  const factors = RULES.map((rule) => {
    const applied = rule.applies(inputs);
    return { id: rule.id, label: rule.label, points: rule.points, applied };
  });

  const raw = factors.filter((f) => f.applied).reduce((sum, f) => sum + f.points, 0);
  const score = Math.min(MAX_SCORE, raw);

  return {
    score,
    level: classify(score),
    factors: factors.filter((f) => f.applied),
    inputs,
    rulesVersion: RULES_VERSION,
  };
}

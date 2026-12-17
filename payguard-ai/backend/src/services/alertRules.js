// Pure alert rules (FR-10). Each alert is linked to an investigation.
import { TRUTH } from './truthDecision.js';

export function buildAlerts({ truthResult, risk }) {
  const alerts = [];
  const hasFactor = (id) => risk.factors.some((f) => f.id === id);

  if (truthResult === TRUTH.DUPLICATE_REFERENCE) {
    alerts.push({ type: 'DUPLICATE_REFERENCE', severity: 'HIGH', title: 'Duplicate payment reference', message: 'This reference or screenshot was already used in an earlier claim.' });
  }
  if (truthResult === TRUTH.AMOUNT_MISMATCH) {
    alerts.push({ type: 'AMOUNT_MISMATCH', severity: 'HIGH', title: 'Amount mismatch', message: 'The claimed amount differs from the PayPal record.' });
  }
  if (truthResult === TRUTH.CURRENCY_MISMATCH) {
    alerts.push({ type: 'CURRENCY_MISMATCH', severity: 'MEDIUM', title: 'Currency mismatch', message: 'The claimed currency differs from the PayPal record.' });
  }
  if ([TRUTH.NO_MATCHING_RECORD, TRUTH.INSUFFICIENT_EVIDENCE, TRUTH.MANUAL_REVIEW_REQUIRED].includes(truthResult)) {
    alerts.push({ type: 'UNVERIFIED_CLAIM', severity: 'MEDIUM', title: 'Unverified payment claim', message: 'No completed PayPal payment could be confirmed for this claim.' });
  }
  if (hasFactor('REPEATED_SUSPICIOUS_CLAIM') || hasFactor('UNUSUAL_FREQUENCY')) {
    alerts.push({ type: 'SUSPICIOUS_ACTIVITY', severity: 'MEDIUM', title: 'Suspicious claim activity', message: 'Repeated unverified claims or unusual claim frequency detected.' });
  }
  if (risk.level === 'HIGH') {
    alerts.push({ type: 'HIGH_RISK_INVESTIGATION', severity: 'HIGH', title: 'High-risk investigation', message: `Risk score ${risk.score}/100 (rules v${risk.rulesVersion}). Review before fulfilling.` });
  }
  return alerts;
}

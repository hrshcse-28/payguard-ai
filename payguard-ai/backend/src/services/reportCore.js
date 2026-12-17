// Pure helpers for the AI investigation report: evidence packet, deterministic fallback,
// grounding validation. No I/O so they can be unit tested.
import { TRUTH_LABELS } from './truthDecision.js';
import { RECOMMENDED_ACTION_LABELS } from './recommend.js';

/** Structured, trusted facts handed to Gemini. Everything the AI may cite lives here. */
export function buildPacket({ evidence, truth, risk, recommendedAction }) {
  return {
    verification_result: truth.result,
    verification_label: TRUTH_LABELS[truth.result],
    claim_from_screenshot_or_merchant_input: {
      amount: truth.claim.amount,
      currency: truth.claim.currency,
      reference: truth.claim.reference,
      timestamp: truth.claim.timestamp,
      note: 'Unverified. Screenshots are not authoritative proof.',
    },
    trusted_paypal_record: truth.record
      ? {
          source: truth.recordSource,
          status: truth.record.status,
          amount: truth.record.amount,
          currency: truth.record.currency,
          paypal_order_id: truth.record.paypal_order_id,
          paypal_capture_id: truth.record.paypal_capture_id,
        }
      : null,
    checks: truth.checks.map((c) => ({ name: c.name, passed: c.passed, detail: c.detail })),
    duplicate_reference_detected: truth.checks.some((c) => c.name === 'no_duplicate_reference' && !c.passed),
    risk: {
      score: risk.score,
      level: risk.level,
      rules_version: risk.rulesVersion,
      applied_factors: risk.factors.map((f) => ({ label: f.label, points: f.points })),
      note: 'Rule-based indicator for human review, not a fraud probability.',
    },
    backend_recommended_action: recommendedAction,
    evidence_meta: { source: evidence.source, ocr_confidence: evidence.ocr_confidence, corrected_by_merchant: evidence.corrected_by_merchant },
  };
}

export const REPORT_SYSTEM_PROMPT = `You are the PayGuard AI Investigation Agent helping an online merchant understand a payment claim.
Rules:
- Use ONLY the JSON evidence packet. Never invent transactions, amounts, IDs, dates or customer facts.
- Separate "verified_facts" (confirmed by the trusted PayPal record or checks) from "suspected_risks" (indicators that need human judgement).
- A screenshot is not proof. A missing record is NOT proof of fraud. Never accuse the customer of fraud; never say an image is manipulated.
- The risk score is a rule-based indicator, not a fraud probability.
- The backend has already chosen the recommended action; explain it, do not change it.
- You cannot refund, cancel, capture or block payments. Anything consequential is the merchant's decision.
- Keep language plain and concise. The customer_message must be polite, non-accusatory, and ask for valid payment confirmation when appropriate.`;

export const REPORT_SCHEMA = {
  type: 'OBJECT',
  properties: {
    summary: { type: 'STRING' },
    verified_facts: { type: 'ARRAY', items: { type: 'STRING' } },
    suspected_risks: { type: 'ARRAY', items: { type: 'STRING' } },
    missing_information: { type: 'ARRAY', items: { type: 'STRING' } },
    next_steps: { type: 'ARRAY', items: { type: 'STRING' } },
    customer_message: { type: 'STRING' },
  },
  required: ['summary', 'verified_facts', 'suspected_risks', 'missing_information', 'next_steps', 'customer_message'],
};

const fmtMoney = (a, c) => (a === null || a === undefined ? 'unknown amount' : `${Number(a).toFixed(2)} ${c || ''}`.trim());

export function fallbackCustomerMessage(truthResult, claim) {
  const ref = claim.reference ? ` (reference ${claim.reference})` : '';
  if (truthResult === 'VERIFIED_MATCH') return `Hi, thank you. We have confirmed your payment${ref} and will process your order now.`;
  return `Hi, thanks for sending your payment details${ref}. We couldn't match it to a completed payment in our PayPal account yet. Could you please share the PayPal transaction ID from your PayPal activity page, or complete the payment through our payment link? We'll process your order as soon as it is confirmed. Thank you!`;
}

/** Deterministic report used when Gemini is unavailable, slow, or returns ungrounded output. */
export function fallbackReport({ truth, risk, recommendedAction }) {
  const facts = [];
  const risks = [];
  const missing = [];
  const { claim, record } = truth;

  if (record) {
    facts.push(`A PayPal record exists for this reference: ${fmtMoney(record.amount, record.currency)}, status ${record.status}.`);
  } else {
    facts.push('No PayPal transaction for this merchant matches the claimed reference.');
  }
  for (const c of truth.checks) if (c.passed && ['amount_matches', 'currency_matches', 'record_completed', 'no_duplicate_reference'].includes(c.name)) facts.push(c.detail + '.');
  for (const c of truth.checks) if (!c.passed && ['amount_matches', 'currency_matches', 'no_duplicate_reference', 'record_completed'].includes(c.name)) risks.push(c.detail + '.');
  for (const f of risk.factors.filter((x) => x.points > 0)) if (!risks.some((r) => r.toLowerCase().includes(f.label.toLowerCase()))) risks.push(`${f.label} (+${f.points} points).`);
  if (!claim.reference) missing.push('A transaction reference (PayPal transaction ID) was not found in the evidence.');
  if (claim.amount === null) missing.push('The paid amount could not be read from the evidence.');
  if (!claim.currency) missing.push('The currency could not be read from the evidence.');
  if (!record && claim.reference) missing.push('A completed PayPal payment for this reference.');

  const steps = {
    PROCEED_FULFILLMENT: ['Proceed with fulfilment: the payment is verified against PayPal.'],
    HOLD_FULFILLMENT: ['Hold fulfilment until a valid, matching payment is confirmed.', 'Ask the customer for the PayPal transaction ID or have them pay via your payment link.'],
    REQUEST_PAYMENT_CONFIRMATION: ['Ask the customer for a clearer screenshot or the PayPal transaction ID.'],
    MANUAL_REVIEW: ['Review the earlier claims and PayPal activity manually before fulfilling.'],
  }[recommendedAction];

  return {
    summary: `${TRUTH_LABELS[truth.result]}. Risk score ${risk.score}/100 (${risk.level.toLowerCase()}). Recommended: ${RECOMMENDED_ACTION_LABELS[recommendedAction]}.`,
    verified_facts: facts,
    suspected_risks: risks,
    missing_information: missing,
    next_steps: steps,
    customer_message: fallbackCustomerMessage(truth.result, claim),
  };
}

const IDLIKE = /\b(?=[A-Z0-9-]*\d)(?=[A-Z0-9-]*[A-Z])[A-Z0-9-]{8,}\b/g;
const MONEYLIKE = /\b\d+\.\d{2}\b/g;

/**
 * Grounding check: every ID-like token and decimal money figure the AI mentions must exist in the
 * evidence packet. Returns the list of ungrounded tokens (empty = grounded).
 */
export function findUngrounded(report, packet) {
  const haystack = JSON.stringify(packet).toUpperCase();
  const text = [report.summary, ...report.verified_facts, ...report.suspected_risks, ...report.missing_information, ...report.next_steps, report.customer_message]
    .join(' \n ');
  const bad = [];
  for (const m of text.toUpperCase().matchAll(IDLIKE)) if (!haystack.includes(m[0])) bad.push(m[0]);
  for (const m of text.matchAll(MONEYLIKE)) {
    const n = Number(m[0]);
    const present = [m[0], String(n), n.toFixed(1)].some((s) => haystack.includes(s.toUpperCase()));
    if (!present) bad.push(m[0]);
  }
  return [...new Set(bad)];
}

const clip = (s, n) => String(s ?? '').slice(0, n);
const strList = (v, max = 8) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, max).map((x) => clip(x, 400)) : []);

/** Validates the shape of an AI report; throws if unusable. */
export function sanitizeReport(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.summary !== 'string') throw new Error('Malformed AI report');
  return {
    summary: clip(raw.summary, 600),
    verified_facts: strList(raw.verified_facts),
    suspected_risks: strList(raw.suspected_risks),
    missing_information: strList(raw.missing_information),
    next_steps: strList(raw.next_steps),
    customer_message: clip(raw.customer_message, 1000),
  };
}

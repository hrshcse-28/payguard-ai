// Payment Truth Engine: pure decision logic (no I/O).
// Inputs are gathered from TRUSTED records by truthEngine.js; screenshots are never authoritative.

export const TRUTH = Object.freeze({
  VERIFIED_MATCH: 'VERIFIED_MATCH',
  AMOUNT_MISMATCH: 'AMOUNT_MISMATCH',
  CURRENCY_MISMATCH: 'CURRENCY_MISMATCH',
  DUPLICATE_REFERENCE: 'DUPLICATE_REFERENCE',
  NO_MATCHING_RECORD: 'NO_MATCHING_RECORD',
  INSUFFICIENT_EVIDENCE: 'INSUFFICIENT_EVIDENCE',
  MANUAL_REVIEW_REQUIRED: 'MANUAL_REVIEW_REQUIRED',
});

export const TRUTH_LABELS = {
  VERIFIED_MATCH: 'Verified Match',
  AMOUNT_MISMATCH: 'Amount Mismatch',
  CURRENCY_MISMATCH: 'Currency Mismatch',
  DUPLICATE_REFERENCE: 'Duplicate Reference',
  NO_MATCHING_RECORD: 'No Matching Record',
  INSUFFICIENT_EVIDENCE: 'Insufficient Evidence',
  MANUAL_REVIEW_REQUIRED: 'Manual Review Required',
};

const sameAmount = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;

/**
 * @param claim       { amount, currency, reference, timestamp }  (all nullable)
 * @param record      trusted payment record or null  { status, amount, currency, ... }
 * @param duplicates  earlier claims that already use this reference / file
 * @param candidates  possible records found WITHOUT a reference (amount+currency+time window)
 */
export function decideTruth({ claim, record, duplicates = [], candidates = [] }) {
  const checks = [];
  const add = (name, passed, detail) => checks.push({ name, passed, detail });

  const hasRef = Boolean(claim.reference);
  const hasAmount = claim.amount !== null && claim.amount !== undefined;
  const hasCurrency = Boolean(claim.currency);

  add('reference_extracted', hasRef, hasRef ? `Reference ${claim.reference}` : 'No transaction reference was extracted');
  add('amount_extracted', hasAmount, hasAmount ? `Claimed amount ${claim.amount}` : 'No amount was extracted');
  add('currency_extracted', hasCurrency, hasCurrency ? `Claimed currency ${claim.currency}` : 'No currency was extracted');

  const duplicate = duplicates.length > 0;
  add(
    'no_duplicate_reference',
    !duplicate,
    duplicate
      ? `This reference/file was already used in ${duplicates.length} earlier claim(s)`
      : 'No earlier claim uses this reference'
  );

  const flags = { duplicate, amountMismatch: false, currencyMismatch: false, recordFound: Boolean(record), recordCompleted: false };

  if (!hasRef && !hasAmount) {
    return { result: TRUTH.INSUFFICIENT_EVIDENCE, checks, flags };
  }

  let result;
  if (record) {
    const completed = record.status === 'COMPLETED';
    flags.recordCompleted = completed;
    add('trusted_record_found', true, `Matching PayPal record found (status ${record.status})`);
    add('record_completed', completed, completed ? 'Payment is completed in PayPal' : `Payment is ${record.status}, not completed`);

    const amountKnown = hasAmount;
    const currencyKnown = hasCurrency;
    const amountOk = amountKnown ? sameAmount(record.amount, claim.amount) : null;
    const currencyOk = currencyKnown ? record.currency === claim.currency : null;
    if (amountKnown) add('amount_matches', amountOk, amountOk ? 'Amount matches PayPal record' : `Claimed ${claim.amount} but PayPal shows ${record.amount}`);
    if (currencyKnown) add('currency_matches', currencyOk, currencyOk ? 'Currency matches PayPal record' : `Claimed ${claim.currency} but PayPal shows ${record.currency}`);
    flags.amountMismatch = amountOk === false;
    flags.currencyMismatch = currencyOk === false;

    if (!completed) result = TRUTH.MANUAL_REVIEW_REQUIRED;
    else if (amountOk === false && currencyOk === false) result = TRUTH.MANUAL_REVIEW_REQUIRED; // conflicting
    else if (amountOk === false) result = TRUTH.AMOUNT_MISMATCH;
    else if (currencyOk === false) result = TRUTH.CURRENCY_MISMATCH;
    else if (amountOk === null || currencyOk === null) result = TRUTH.MANUAL_REVIEW_REQUIRED; // incomplete
    else result = TRUTH.VERIFIED_MATCH;
  } else if (hasRef) {
    add('trusted_record_found', false, 'No PayPal transaction with this reference was found for this merchant');
    result = TRUTH.NO_MATCHING_RECORD; // absence is NOT proof of fraud
  } else {
    add('trusted_record_found', false, 'No reference to look up');
    if (candidates.length > 0) {
      add('possible_candidates', true, `${candidates.length} PayPal record(s) share the claimed amount/currency/time window; cannot confirm without a reference`);
      result = TRUTH.MANUAL_REVIEW_REQUIRED;
    } else {
      result = TRUTH.INSUFFICIENT_EVIDENCE;
    }
  }

  // A reference/file reused across claims always needs a human, even if it matches a real payment.
  if (duplicate) result = TRUTH.DUPLICATE_REFERENCE;

  return { result, checks, flags };
}

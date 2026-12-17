// Pure text -> payment fields parser (no I/O, easy to unit test).
// OCR output is untrusted and noisy: every field may be null, and nothing here
// establishes that a screenshot is authentic.

const SYMBOL_TO_CURRENCY = { '$': 'USD', '€': 'EUR', '£': 'GBP', '₹': 'INR' };
const CURRENCY_CODES = ['USD', 'EUR', 'GBP', 'INR', 'AUD', 'CAD', 'JPY', 'SGD', 'CHF', 'CNY', 'AED', 'NZD', 'MXN', 'BRL'];
const NUM = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)';
const CODE = `(${CURRENCY_CODES.join('|')})`;
const SYM = '([$€£₹])';

const toNumber = (s) => Number(String(s).replace(/,/g, ''));

export function parseAmountAndCurrency(text) {
  const patterns = [
    // "Amount: $49.99" / "Total paid USD 49.99"
    new RegExp(`(?:amount|total|paid|payment|sent)[^\\n\\d$€£₹]{0,25}${SYM}\\s?${NUM}`, 'i'),
    new RegExp(`(?:amount|total|paid|payment|sent)[^\\n\\d]{0,25}${CODE}\\s?${NUM}`, 'i'),
    new RegExp(`(?:amount|total|paid|payment|sent)[^\\n\\d]{0,25}${NUM}\\s?${CODE}`, 'i'),
    new RegExp(`${SYM}\\s?${NUM}`),
    new RegExp(`\\b${CODE}\\s?${NUM}`, 'i'),
    new RegExp(`${NUM}\\s?${CODE}\\b`, 'i'),
  ];
  const shapes = ['sym-num', 'code-num', 'num-code', 'sym-num', 'code-num', 'num-code'];
  for (let i = 0; i < patterns.length; i++) {
    const m = text.match(patterns[i]);
    if (!m) continue;
    if (shapes[i] === 'sym-num') return { amount: toNumber(m[2]), currency: SYMBOL_TO_CURRENCY[m[1]] };
    if (shapes[i] === 'code-num') return { amount: toNumber(m[2]), currency: m[1].toUpperCase() };
    return { amount: toNumber(m[1]), currency: m[2].toUpperCase() };
  }
  return { amount: null, currency: null };
}

export function parseReference(text) {
  const labelled = text.match(
    /(?:transaction|txn|trans\.?|capture|payment|reference|ref)\s*(?:id|no\.?|number|#)?\s*[:#-]?\s*([A-Z0-9][A-Z0-9-]{7,24})/i
  );
  if (labelled && /\d/.test(labelled[1]) && /[A-Za-z]/.test(labelled[1])) return labelled[1].toUpperCase();
  // PayPal IDs are 17 uppercase alphanumerics containing letters and digits.
  for (const m of text.matchAll(/\b[A-Z0-9]{17}\b/g)) {
    if (/\d/.test(m[0]) && /[A-Z]/.test(m[0])) return m[0];
  }
  return null;
}

const MONTHS = 'Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec';

export function parseTimestamp(text) {
  const candidates = [
    /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{1,2}:\d{2}(?::\d{2})?(?:\s?[AP]M)?)?/i,
    new RegExp(`\\b(?:${MONTHS})[a-z]*\\.?\\s+\\d{1,2},?\\s+\\d{4}(?:,?\\s+(?:at\\s+)?\\d{1,2}:\\d{2}(?::\\d{2})?\\s?(?:[AP]M)?)?`, 'i'),
    new RegExp(`\\b\\d{1,2}\\s+(?:${MONTHS})[a-z]*\\.?,?\\s+\\d{4}(?:,?\\s+\\d{1,2}:\\d{2}(?::\\d{2})?\\s?(?:[AP]M)?)?`, 'i'),
  ];
  for (const re of candidates) {
    const m = text.match(re);
    if (!m) continue;
    const parsed = Date.parse(m[0].replace(/\bat\b/i, '').replace(/Sept/i, 'Sep'));
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  }
  return null;
}

export function parsePaymentText(rawText) {
  const text = String(rawText || '').replace(/ /g, ' ');
  const { amount, currency } = parseAmountAndCurrency(text);
  return {
    amount,
    currency,
    reference: parseReference(text),
    timestamp: parseTimestamp(text),
  };
}

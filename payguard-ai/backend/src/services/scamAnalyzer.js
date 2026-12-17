// FR-11 (optional, P2): heuristic scam message / URL analysis.
// URLs are parsed as TEXT only: they are never fetched or visited. Results are indicators, not verdicts.

const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'cutt.ly', 'rb.gy', 'shorturl.at']);
const RISKY_TLDS = new Set(['zip', 'mov', 'xyz', 'top', 'click', 'icu', 'tk', 'gq', 'work', 'support']);
const BRAND_WORDS = ['paypal', 'amazon', 'apple', 'microsoft', 'netflix', 'bank'];

const KEYWORD_RULES = [
  { id: 'URGENCY', re: /\b(urgent|immediately|within 24 hours|final notice|act now|expires? (today|soon)|last warning)\b/i, text: 'Creates urgency or pressure to act quickly.' },
  { id: 'CREDENTIALS', re: /\b(password|otp|one[- ]time (code|password)|pin|cvv|card number|verify your (account|identity))\b/i, text: 'Asks for credentials, codes or card details.' },
  { id: 'ACCOUNT_THREAT', re: /\b(account (has been )?(suspended|locked|limited|closed)|unusual activity|unauthori[sz]ed (login|access))\b/i, text: 'Threatens an account problem.' },
  { id: 'OVERPAYMENT', re: /\b(overpaid|sent too much|refund (the )?(difference|excess)|send back (the )?(difference|extra))\b/i, text: 'Overpayment-and-refund pattern, common in payment scams.' },
  { id: 'PAYMENT_PROOF', re: /\b(payment (has been )?(sent|done|completed)|check (your )?(paypal|account)|screenshot (attached|below))\b/i, text: 'Claims payment was sent without a verifiable transaction reference.' },
  { id: 'OFF_PLATFORM', re: /\b(whatsapp|telegram|gift ?cards?|crypto|bitcoin|wire transfer|western union)\b/i, text: 'Pushes to an off-platform or hard-to-reverse payment method.' },
  { id: 'PRIZE', re: /\b(you(?:'| ha)ve won|lottery|claim your (prize|reward)|free gift)\b/i, text: 'Prize or reward lure.' },
];

export function extractUrls(text) {
  const t = String(text);
  const found = [
    ...(t.match(/\b(?:https?:\/\/|www\.)[^\s<>"')]+/gi) || []),
    ...(t.match(/(?<![@\w./-])[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\/[^\s<>"')]*/gi) || []), // scheme-less links such as bit.ly/abc
  ].map((u) => u.replace(/[.,;:!?]+$/, ''));
  const seen = new Set();
  return found.filter((u) => {
    const key = u.replace(/^https?:\/\//i, '').toLowerCase();
    if (seen.has(key) || [...seen].some((k) => k.startsWith(key))) return false;
    seen.add(key);
    return true;
  }).slice(0, 10);
}

function analyzeUrl(raw) {
  const issues = [];
  let host = '';
  try {
    host = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.toLowerCase();
  } catch {
    return { url: raw, host: null, issues: ['Could not be parsed as a valid URL.'] };
  }
  if (SHORTENERS.has(host)) issues.push('Uses a link shortener that hides the real destination.');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) issues.push('Points to a raw IP address instead of a domain name.');
  if (host.includes('xn--')) issues.push('Contains punycode, which can disguise look-alike characters.');
  const labels = host.split('.');
  const tld = labels[labels.length - 1];
  if (RISKY_TLDS.has(tld)) issues.push(`Uses the .${tld} top-level domain, often abused in scams.`);
  if (labels.length > 4) issues.push('Has an unusually long chain of subdomains.');
  const registrable = labels.slice(-2).join('.');
  for (const brand of BRAND_WORDS) {
    if (host.includes(brand) && !registrable.startsWith(`${brand}.`)) {
      issues.push(`Mentions "${brand}" but the domain is ${registrable}, which may be an impersonation.`);
      break;
    }
  }
  if (/@/.test(raw.split('//')[1]?.split('/')[0] || '')) issues.push('Contains "@" in the address, a known URL-masking trick.');
  return { url: raw, host, issues };
}

export function analyzeScamText(text) {
  const input = String(text || '').slice(0, 5000);
  const indicators = KEYWORD_RULES.filter((r) => r.re.test(input)).map((r) => ({ id: r.id, text: r.text }));
  const urls = extractUrls(input).map(analyzeUrl);
  const urlIssues = urls.reduce((n, u) => n + u.issues.length, 0);

  const points = indicators.length + urlIssues;
  const level = points >= 4 ? 'HIGH' : points >= 2 ? 'MEDIUM' : 'LOW';
  const recommendations = [
    'Do not click links or open attachments in this message.',
    'Never share passwords, one-time codes or card details.',
    'Verify any payment directly in your PayPal account or run it through PayGuard verification, not via the message.',
  ];
  if (indicators.some((i) => i.id === 'OVERPAYMENT')) recommendations.push('Do not refund any "overpayment" until the original payment is confirmed in your PayPal account.');
  return {
    level,
    disclaimer: 'Heuristic indicators only, not a definitive fraud verdict. URLs were analysed as text and never visited.',
    indicators,
    urls,
    recommendations,
  };
}

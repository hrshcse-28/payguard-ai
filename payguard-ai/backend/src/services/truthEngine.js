import { db } from '../lib/db.js';
import * as paypal from './paypal.js';
import { decideTruth } from './truthDecision.js';

const normRef = (r) => (r ? String(r).trim().toUpperCase() : null);
const WINDOW_MS = 48 * 3600 * 1000;

function claimFromEvidence(e) {
  return {
    amount: e.extracted_amount === null || e.extracted_amount === undefined ? null : Number(e.extracted_amount),
    currency: e.extracted_currency ? String(e.extracted_currency).trim().toUpperCase() : null,
    reference: normRef(e.extracted_reference),
    timestamp: e.extracted_timestamp || null,
  };
}

/** Looks the reference up in trusted records: local PayPal-sourced rows first, then PayPal live. */
export async function findTrustedRecord(merchantId, reference) {
  const ref = normRef(reference);
  if (!ref) return { record: null, source: null };

  const { data: local } = await db
    .from('transactions')
    .select('id,paypal_order_id,paypal_capture_id,amount,currency,status,captured_at,payer_name,created_at')
    .eq('merchant_id', merchantId)
    .or(`paypal_capture_id.eq.${ref},paypal_order_id.eq.${ref}`)
    .limit(1)
    .maybeSingle();
  if (local) return { record: { ...local, amount: Number(local.amount) }, source: 'database' };

  // Live fallback (order id only): PayPal returns it only if it belongs to this app's credentials.
  // Rows are never created from it, so it cannot be used to plant records for other merchants.
  try {
    const order = await paypal.getOrder(ref);
    const owned = await db.from('transactions').select('id').eq('paypal_order_id', order.id).neq('merchant_id', merchantId).limit(1);
    if (owned.data?.length) return { record: null, source: null }; // belongs to another merchant
    const capture = paypal.extractCapture(order);
    if (capture) {
      return {
        record: { id: null, paypal_order_id: order.id, paypal_capture_id: capture.id, amount: capture.amount, currency: capture.currency, status: capture.status },
        source: 'paypal_live',
      };
    }
  } catch {
    // 404 / network: fall through, treated as "not found" (never as fraud).
  }
  return { record: null, source: null };
}

/** check_duplicate_reference: earlier investigated claims by this merchant using the same reference or file. */
export async function findDuplicateClaims(merchantId, evidence, { excludeEvidenceId = evidence?.id } = {}) {
  const ref = normRef(evidence.extracted_reference);
  const found = new Map();

  if (ref) {
    const { data } = await db
      .from('investigations')
      .select('id,created_at,truth_result,evidence:payment_evidence!inner(id,extracted_reference)')
      .eq('merchant_id', merchantId)
      .eq('evidence.extracted_reference', ref)
      .limit(50);
    for (const row of data || []) if (row.evidence.id !== excludeEvidenceId) found.set(row.id, { investigationId: row.id, createdAt: row.created_at, via: 'reference' });
  }
  if (evidence.sha256) {
    const { data } = await db
      .from('investigations')
      .select('id,created_at,evidence:payment_evidence!inner(id,sha256)')
      .eq('merchant_id', merchantId)
      .eq('evidence.sha256', evidence.sha256)
      .limit(50);
    for (const row of data || []) if (row.evidence.id !== excludeEvidenceId && !found.has(row.id)) found.set(row.id, { investigationId: row.id, createdAt: row.created_at, via: 'file' });
  }
  return [...found.values()];
}

async function findCandidates(merchantId, claim) {
  if (claim.amount === null || !claim.currency) return [];
  let q = db
    .from('transactions')
    .select('id,paypal_order_id,paypal_capture_id,amount,currency,status,created_at')
    .eq('merchant_id', merchantId)
    .eq('amount', claim.amount)
    .eq('currency', claim.currency)
    .eq('status', 'COMPLETED')
    .limit(10);
  if (claim.timestamp) {
    const t = new Date(claim.timestamp).getTime();
    q = q.gte('created_at', new Date(t - WINDOW_MS).toISOString()).lte('created_at', new Date(t + WINDOW_MS).toISOString());
  }
  return (await q).data || [];
}

/** Full Payment Truth Engine evaluation for one piece of evidence. */
export async function evaluateClaim(merchantId, evidence) {
  const claim = claimFromEvidence(evidence);
  const { record, source } = await findTrustedRecord(merchantId, claim.reference);
  const duplicates = await findDuplicateClaims(merchantId, evidence);
  const candidates = !record && !claim.reference ? await findCandidates(merchantId, claim) : [];

  const decision = decideTruth({ claim, record, duplicates, candidates });
  return { ...decision, claim, record, recordSource: source, duplicates };
}

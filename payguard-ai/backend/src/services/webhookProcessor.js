import { db, must } from '../lib/db.js';
import { STATUS_RANK } from './paypal.js';
import { audit } from './audit.js';

const EVENT_STATUS = {
  'PAYMENT.CAPTURE.COMPLETED': 'COMPLETED',
  'PAYMENT.CAPTURE.PENDING': 'PENDING',
  'PAYMENT.CAPTURE.DENIED': 'DECLINED',
  'PAYMENT.CAPTURE.DECLINED': 'DECLINED',
  'PAYMENT.CAPTURE.REFUNDED': 'REFUNDED',
  'PAYMENT.CAPTURE.REVERSED': 'REFUNDED',
};

/**
 * Idempotent webhook processing.
 *  - paypal_event_id is UNIQUE, so a replayed event cannot be inserted twice.
 *  - An already PROCESSED/IGNORED event is acknowledged without re-applying.
 *  - A FAILED event is retried (PayPal re-delivers on non-2xx).
 *  - applyEvent itself only moves status forward (STATUS_RANK), so even two
 *    concurrent deliveries converge on the same state.
 */
export async function processWebhookEvent(event) {
  if (!event?.id || !event?.event_type) throw Object.assign(new Error('Malformed webhook event'), { status: 400 });

  const inserted = await db
    .from('webhook_events')
    .insert({
      paypal_event_id: event.id,
      event_type: event.event_type,
      resource_id: event.resource?.id ?? null,
      payload: event,
    })
    .select()
    .single();

  let record = inserted.data;
  if (inserted.error) {
    if (inserted.error.code !== '23505') throw new Error(`webhook insert failed: ${inserted.error.message}`);
    const existing = must(
      await db.from('webhook_events').select('*').eq('paypal_event_id', event.id).single(),
      'Load webhook event'
    );
    if (existing.status === 'PROCESSED' || existing.status === 'IGNORED') {
      return { duplicate: true, applied: false };
    }
    record = existing; // previously FAILED / stuck in RECEIVED: retry
  }

  try {
    const outcome = await applyEvent(event);
    await db
      .from('webhook_events')
      .update({
        status: outcome.applied ? 'PROCESSED' : 'IGNORED',
        attempts: (record.attempts || 0) + 1,
        processed_at: new Date().toISOString(),
        error: outcome.reason || null,
      })
      .eq('id', record.id);
    return { duplicate: false, ...outcome };
  } catch (err) {
    await db
      .from('webhook_events')
      .update({ status: 'FAILED', attempts: (record.attempts || 0) + 1, error: String(err.message).slice(0, 500) })
      .eq('id', record.id);
    throw err;
  }
}

async function applyEvent(event) {
  const newStatus = EVENT_STATUS[event.event_type];
  if (!newStatus) return { applied: false, reason: `Unhandled event type ${event.event_type}` };

  const capture = event.resource || {};
  const orderId = capture.supplementary_data?.related_ids?.order_id || null;

  let txn = null;
  if (capture.id) {
    txn = (await db.from('transactions').select('*').eq('paypal_capture_id', capture.id).maybeSingle()).data;
  }
  if (!txn && orderId) {
    txn = (await db.from('transactions').select('*').eq('paypal_order_id', orderId).maybeSingle()).data;
  }
  if (!txn) return { applied: false, reason: 'No matching transaction for this event' };

  if ((STATUS_RANK[newStatus] ?? 0) < (STATUS_RANK[txn.status] ?? 0)) {
    return { applied: false, reason: `Out-of-order event ignored (${txn.status} -> ${newStatus})` };
  }

  const update = { status: newStatus, paypal_capture_id: capture.id || txn.paypal_capture_id };
  if (capture.amount?.value) {
    update.amount = Number(capture.amount.value);
    update.currency = capture.amount.currency_code;
  }
  if (newStatus === 'COMPLETED' && !txn.captured_at) update.captured_at = capture.create_time || new Date().toISOString();

  must(await db.from('transactions').update(update).eq('id', txn.id), 'Update transaction from webhook');
  await audit({
    merchantId: txn.merchant_id,
    actor: 'paypal_webhook',
    action: 'transaction.status_updated',
    entityType: 'transaction',
    entityId: txn.id,
    metadata: { event_id: event.id, event_type: event.event_type, from: txn.status, to: newStatus },
  });
  return { applied: true };
}

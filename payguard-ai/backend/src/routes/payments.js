import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.js';
import { db, must } from '../lib/db.js';
import { asyncHandler, HttpError } from '../lib/http.js';
import * as paypal from '../services/paypal.js';
import { audit } from '../services/audit.js';

const router = Router();

const createSchema = z.object({
  amount: z.coerce.number().positive().max(100000),
  currency: z.string().trim().length(3).transform((s) => s.toUpperCase()).default('USD'),
  description: z.string().trim().max(127).optional(),
});

// Create a PayPal Sandbox order for this merchant.
router.post('/orders', asyncHandler(async (req, res) => {
  if (!paypal.paypalEnabled) throw new HttpError(503, 'PayPal is not configured. In local mode use the demo payment instead.');
  const body = createSchema.parse(req.body);
  const order = await paypal.createOrder({
    ...body,
    referenceId: `pg-${req.merchantId.slice(0, 8)}`,
    requestId: randomUUID(),
  });

  const txn = must(
    await db
      .from('transactions')
      .insert({
        merchant_id: req.merchantId,
        paypal_order_id: order.id,
        amount: body.amount,
        currency: body.currency,
        status: 'CREATED',
        description: body.description || null,
        raw: order,
      })
      .select()
      .single(),
    'Create transaction'
  );

  await audit({ merchantId: req.merchantId, actor: 'merchant', action: 'payment.order_created', entityType: 'transaction', entityId: txn.id, metadata: { order_id: order.id } });
  res.status(201).json({ orderId: order.id, transaction: txn });
}));

// LOCAL MODE ONLY: records a clearly-tagged DEMO completed payment so the verification flows can be
// tried without PayPal. It is not a real PayPal payment and the UI labels it as demo data.
router.post('/demo', asyncHandler(async (req, res) => {
  if (!config.localMode) throw new HttpError(404, 'Not found');
  const body = createSchema.parse(req.body);
  const rand = (n) => Array.from({ length: n }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
  const txn = must(
    await db.from('transactions').insert({
      merchant_id: req.merchantId,
      paypal_order_id: `DEMO1${rand(12)}`,
      paypal_capture_id: `DEMO1${rand(12)}`,
      amount: body.amount,
      currency: body.currency,
      status: 'COMPLETED',
      description: body.description ? `Demo: ${body.description}` : 'Demo payment',
      payer_name: 'Demo Buyer',
      captured_at: new Date().toISOString(),
      raw: { source: 'demo_local' },
    }).select().single(),
    'Create demo transaction'
  );
  await audit({ merchantId: req.merchantId, actor: 'merchant', action: 'payment.demo_created', entityType: 'transaction', entityId: txn.id, metadata: { demo: true } });
  res.status(201).json({ transaction: txn });
}));

// Capture an approved order. Payment status comes from PayPal's response, never from the client.
router.post('/orders/:orderId/capture', asyncHandler(async (req, res) => {
  const orderId = String(req.params.orderId);
  const txn = (
    await db.from('transactions').select('*').eq('paypal_order_id', orderId).eq('merchant_id', req.merchantId).maybeSingle()
  ).data;
  if (!txn) throw new HttpError(404, 'Order not found');
  if (txn.status === 'COMPLETED') return res.json({ transaction: txn, alreadyCaptured: true });

  let order;
  try {
    order = await paypal.captureOrder(orderId, `capture-${txn.id}`);
  } catch (err) {
    const issue = err?.body?.details?.[0]?.issue;
    if (issue === 'ORDER_ALREADY_CAPTURED') order = await paypal.getOrder(orderId);
    else if (err instanceof paypal.PayPalError && err.status < 500) {
      throw new HttpError(422, 'PayPal could not capture this order', err.body?.details?.[0]?.description);
    } else throw err;
  }

  const capture = paypal.extractCapture(order);
  if (!capture) throw new HttpError(502, 'PayPal returned no capture details');

  // Don't downgrade a status already advanced by a webhook.
  const nextStatus =
    (paypal.STATUS_RANK[capture.status] ?? 0) >= (paypal.STATUS_RANK[txn.status] ?? 0) ? capture.status : txn.status;

  const updated = must(
    await db
      .from('transactions')
      .update({
        status: nextStatus,
        paypal_capture_id: capture.id,
        amount: capture.amount,
        currency: capture.currency,
        payer_name: capture.payerName,
        payer_email: capture.payerEmail,
        captured_at: capture.status === 'COMPLETED' ? capture.createTime || new Date().toISOString() : null,
        raw: order,
      })
      .eq('id', txn.id)
      .eq('merchant_id', req.merchantId)
      .select()
      .single(),
    'Update transaction'
  );

  await audit({ merchantId: req.merchantId, actor: 'merchant', action: 'payment.captured', entityType: 'transaction', entityId: txn.id, metadata: { capture_id: capture.id, status: nextStatus } });
  res.json({ transaction: updated });
}));

export default router;

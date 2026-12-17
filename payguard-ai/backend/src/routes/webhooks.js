import { verifyWebhookSignature } from '../services/paypal.js';
import { processWebhookEvent } from '../services/webhookProcessor.js';

/**
 * POST /api/webhooks/paypal  (mounted with express.raw so the exact bytes are verified)
 * Not behind merchant auth: authenticity comes from PayPal's signature verification.
 */
export async function paypalWebhook(req, res) {
  try {
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    if (!rawBody) return res.status(400).json({ error: 'Empty body' });

    const valid = await verifyWebhookSignature({ headers: req.headers, rawBody });
    if (!valid) return res.status(400).json({ error: 'Invalid webhook signature' });

    const result = await processWebhookEvent(JSON.parse(rawBody));
    return res.status(200).json({ received: true, duplicate: result.duplicate, applied: result.applied });
  } catch (err) {
    console.error('[webhook] processing failed:', err.message);
    // Non-2xx makes PayPal retry delivery later (safe: processing is idempotent).
    return res.status(err.status === 400 ? 400 : 500).json({ error: 'Webhook processing failed' });
  }
}

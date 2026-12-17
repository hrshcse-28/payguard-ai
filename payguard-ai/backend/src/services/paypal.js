import { config } from '../config.js';

const { baseUrl, clientId, secret, webhookId } = config.paypal;

export class PayPalError extends Error {
  constructor(status, body, message) {
    super(message || `PayPal API error (${status})`);
    this.status = status;
    this.body = body;
  }
}

export const paypalEnabled = Boolean(clientId && secret);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let tokenCache = { token: null, expiresAt: 0 };

async function getAccessToken() {
  if (!paypalEnabled) throw new PayPalError(503, {}, 'PayPal is not configured');
  if (tokenCache.token && Date.now() < tokenCache.expiresAt - 30_000) return tokenCache.token;
  const basic = Buffer.from(`${clientId}:${secret}`).toString('base64');
  const res = await fetch(`${baseUrl}/v1/oauth2/token`, {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(10_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new PayPalError(res.status, body, 'PayPal authentication failed');
  tokenCache = { token: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
  return tokenCache.token;
}

/** Calls PayPal with retry/backoff on network errors, 429 and 5xx (temporary failures). */
async function ppFetch(path, { method = 'GET', body, requestId } = {}, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      const token = await getAccessToken();
      const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
      if (requestId) headers['PayPal-Request-Id'] = requestId; // PayPal-side idempotency
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) tokenCache = { token: null, expiresAt: 0 };
      if (res.ok) return data;
      const retryable = res.status === 429 || res.status >= 500;
      lastErr = new PayPalError(res.status, data);
      if (!retryable) throw lastErr;
    } catch (err) {
      if (err instanceof PayPalError && err.status < 500 && err.status !== 429) throw err;
      lastErr = err;
    }
    if (i < attempts - 1) await sleep(300 * 2 ** i);
  }
  console.error('[paypal] giving up after retries:', lastErr?.message);
  throw lastErr;
}

export function createOrder({ amount, currency, description, referenceId, requestId }) {
  return ppFetch('/v2/checkout/orders', {
    method: 'POST',
    requestId,
    body: {
      intent: 'CAPTURE',
      purchase_units: [
        {
          reference_id: referenceId,
          description,
          amount: { currency_code: currency, value: Number(amount).toFixed(2) },
        },
      ],
    },
  });
}

export const captureOrder = (orderId, requestId) =>
  ppFetch(`/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, { method: 'POST', requestId, body: {} });

export const getOrder = (orderId) => ppFetch(`/v2/checkout/orders/${encodeURIComponent(orderId)}`);

/** Verifies a webhook with PayPal's verify-webhook-signature API. */
export async function verifyWebhookSignature({ headers, rawBody }) {
  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return false;
  }
  const h = (name) => headers[name];
  if (!h('paypal-transmission-id') || !h('paypal-transmission-sig')) return false;
  const result = await ppFetch('/v1/notifications/verify-webhook-signature', {
    method: 'POST',
    body: {
      auth_algo: h('paypal-auth-algo'),
      cert_url: h('paypal-cert-url'),
      transmission_id: h('paypal-transmission-id'),
      transmission_sig: h('paypal-transmission-sig'),
      transmission_time: h('paypal-transmission-time'),
      webhook_id: webhookId,
      webhook_event: event,
    },
  });
  return result.verification_status === 'SUCCESS';
}

// ---------- normalisation helpers ----------

export const STATUS_RANK = { CREATED: 0, APPROVED: 1, FAILED: 1, PENDING: 2, COMPLETED: 3, DECLINED: 3, REFUNDED: 4 };

export function mapCaptureStatus(status) {
  switch (String(status || '').toUpperCase()) {
    case 'COMPLETED': return 'COMPLETED';
    case 'PENDING': return 'PENDING';
    case 'DECLINED':
    case 'DENIED':
    case 'FAILED': return 'DECLINED';
    case 'REFUNDED':
    case 'PARTIALLY_REFUNDED': return 'REFUNDED';
    default: return 'PENDING';
  }
}

/** Pulls the first capture out of an Orders v2 response. */
export function extractCapture(order) {
  const capture = order?.purchase_units?.[0]?.payments?.captures?.[0];
  if (!capture) return null;
  return {
    id: capture.id,
    status: mapCaptureStatus(capture.status),
    amount: Number(capture.amount?.value),
    currency: capture.amount?.currency_code,
    createTime: capture.create_time || null,
    payerName: [order?.payer?.name?.given_name, order?.payer?.name?.surname].filter(Boolean).join(' ') || null,
    payerEmail: order?.payer?.email_address || null,
  };
}

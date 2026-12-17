import { Router } from 'express';
import { z } from 'zod';
import { db, must } from '../lib/db.js';
import { asyncHandler, HttpError, requireUuid } from '../lib/http.js';

const router = Router();

const listSchema = z.object({
  status: z.enum(['CREATED', 'APPROVED', 'PENDING', 'COMPLETED', 'DECLINED', 'REFUNDED', 'FAILED']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

router.get('/', asyncHandler(async (req, res) => {
  const q = listSchema.parse(req.query);
  let query = db
    .from('transactions')
    .select('id,paypal_order_id,paypal_capture_id,amount,currency,status,description,payer_name,payer_email,captured_at,created_at')
    .eq('merchant_id', req.merchantId)
    .order('created_at', { ascending: false })
    .range(q.offset, q.offset + q.limit - 1);
  if (q.status) query = query.eq('status', q.status);
  res.json({ transactions: must(await query, 'List transactions') });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id);
  const txn = (
    await db.from('transactions').select('*').eq('id', id).eq('merchant_id', req.merchantId).maybeSingle()
  ).data;
  if (!txn) throw new HttpError(404, 'Transaction not found');
  const investigations = must(
    await db
      .from('investigations')
      .select('id,status,truth_result,risk_score,risk_level,created_at')
      .eq('matched_transaction_id', id)
      .eq('merchant_id', req.merchantId)
      .order('created_at', { ascending: false }),
    'Load related investigations'
  );
  const { raw, ...safe } = txn; // raw PayPal payload stays server-side
  res.json({ transaction: safe, investigations });
}));

export default router;

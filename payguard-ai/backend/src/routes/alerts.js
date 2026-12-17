import { Router } from 'express';
import { z } from 'zod';
import { db, must } from '../lib/db.js';
import { asyncHandler, HttpError, requireUuid } from '../lib/http.js';
import { audit } from '../services/audit.js';

const router = Router();
const STATUSES = ['NEW', 'UNDER_REVIEW', 'RESOLVED', 'DISMISSED'];

router.get('/', asyncHandler(async (req, res) => {
  const q = z.object({ status: z.enum(STATUSES).optional(), limit: z.coerce.number().int().min(1).max(200).default(100) }).parse(req.query);
  let query = db.from('alerts').select('id,type,severity,title,message,status,investigation_id,created_at,updated_at')
    .eq('merchant_id', req.merchantId).order('created_at', { ascending: false }).limit(q.limit);
  if (q.status) query = query.eq('status', q.status);
  res.json({ alerts: must(await query, 'List alerts') });
}));

router.patch('/:id', asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id);
  const { status } = z.object({ status: z.enum(STATUSES) }).parse(req.body);
  const alert = (await db.from('alerts').update({ status }).eq('id', id).eq('merchant_id', req.merchantId).select().maybeSingle()).data;
  if (!alert) throw new HttpError(404, 'Alert not found');
  await audit({ merchantId: req.merchantId, actor: 'merchant', action: 'alert.status_changed', entityType: 'alert', entityId: id, metadata: { status } });
  res.json({ alert });
}));

export default router;

import { Router } from 'express';
import { z } from 'zod';
import { db, must } from '../lib/db.js';
import { asyncHandler } from '../lib/http.js';

const router = Router();

// Read-only view of this merchant's audit trail (important system and merchant activity).
router.get('/', asyncHandler(async (req, res) => {
  const q = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).default(0) }).parse(req.query);
  const logs = must(
    await db.from('audit_logs').select('id,actor,action,entity_type,entity_id,metadata,created_at')
      .eq('merchant_id', req.merchantId).order('created_at', { ascending: false }).range(q.offset, q.offset + q.limit - 1),
    'List audit logs'
  );
  res.json({ logs });
}));

export default router;

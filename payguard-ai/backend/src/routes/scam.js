import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../lib/http.js';
import { analyzeScamText } from '../services/scamAnalyzer.js';
import { audit } from '../services/audit.js';

const router = Router();

router.post('/analyze', asyncHandler(async (req, res) => {
  const { text } = z.object({ text: z.string().trim().min(5).max(5000) }).parse(req.body);
  const result = analyzeScamText(text);
  await audit({ merchantId: req.merchantId, actor: 'merchant', action: 'scam.analyzed', metadata: { level: result.level } });
  res.json(result);
}));

export default router;

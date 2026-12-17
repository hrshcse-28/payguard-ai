import { Router } from 'express';
import multer from 'multer';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.js';
import { db, must } from '../lib/db.js';
import { asyncHandler, HttpError, requireUuid } from '../lib/http.js';
import { extractText, sniffImage } from '../services/ocr.js';
import { parsePaymentText } from '../services/ocrParser.js';
import { audit } from '../services/audit.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxEvidenceBytes, files: 1 } });

const optionalText = (max) => z.string().trim().max(max).optional().transform((v) => v || null);
const metaSchema = z.object({ claimant: optionalText(120), orderRef: optionalText(80), notes: optionalText(500) });

const fieldsSchema = z.object({
  amount: z.coerce.number().nonnegative().max(1e9).nullable().optional(),
  currency: z.string().trim().length(3).transform((s) => s.toUpperCase()).nullable().optional(),
  reference: z.string().trim().min(4).max(40).transform((s) => s.toUpperCase()).nullable().optional(),
  timestamp: z.string().datetime({ offset: true }).nullable().optional(),
});

const PUBLIC_COLUMNS =
  'id,source,file_name,mime_type,file_size,ocr_provider,ocr_confidence,extracted_amount,extracted_currency,extracted_reference,extracted_timestamp,claimant,order_ref,notes,corrected_by_merchant,created_at';

// Upload a payment screenshot: validate -> store privately -> OCR -> extract fields.
router.post('/', upload.single('file'), asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, 'A screenshot file is required');
  const kind = sniffImage(req.file.buffer);
  if (!kind) throw new HttpError(415, 'Only PNG, JPEG or WebP images are accepted');
  const meta = metaSchema.parse(req.body);

  const id = randomUUID();
  const storagePath = `${req.merchantId}/${id}.${kind.ext}`;
  const sha256 = createHash('sha256').update(req.file.buffer).digest('hex');

  const up = await db.storage.from(config.evidenceBucket).upload(storagePath, req.file.buffer, { contentType: kind.mime, upsert: false });
  if (up.error) throw new HttpError(502, 'Could not store evidence file');

  let ocr = { text: '', confidence: null, provider: 'failed' };
  try {
    ocr = await extractText(req.file.buffer);
  } catch (err) {
    console.error('[ocr] failed:', err.message); // merchant can still enter the fields manually
  }
  const parsed = parsePaymentText(ocr.text);

  const evidence = must(
    await db
      .from('payment_evidence')
      .insert({
        id,
        merchant_id: req.merchantId,
        source: 'screenshot',
        storage_path: storagePath,
        file_name: String(req.file.originalname || 'screenshot').slice(0, 200),
        mime_type: kind.mime,
        file_size: req.file.size,
        sha256,
        ocr_provider: ocr.provider,
        ocr_text: ocr.text.slice(0, 20000),
        ocr_confidence: ocr.confidence,
        extracted_amount: parsed.amount,
        extracted_currency: parsed.currency,
        extracted_reference: parsed.reference,
        extracted_timestamp: parsed.timestamp,
        claimant: meta.claimant,
        order_ref: meta.orderRef,
        notes: meta.notes,
      })
      .select(PUBLIC_COLUMNS)
      .single(),
    'Save evidence'
  );

  await audit({ merchantId: req.merchantId, actor: 'merchant', action: 'evidence.uploaded', entityType: 'evidence', entityId: id, metadata: { ocr_provider: ocr.provider, extracted: parsed } });
  res.status(201).json({ evidence });
}));

// A claim without a screenshot (e.g. customer typed a transaction ID in chat).
router.post('/manual', asyncHandler(async (req, res) => {
  const fields = fieldsSchema.parse(req.body);
  const meta = metaSchema.parse(req.body);
  const evidence = must(
    await db
      .from('payment_evidence')
      .insert({
        merchant_id: req.merchantId,
        source: 'manual',
        extracted_amount: fields.amount ?? null,
        extracted_currency: fields.currency ?? null,
        extracted_reference: fields.reference ?? null,
        extracted_timestamp: fields.timestamp ?? null,
        claimant: meta.claimant,
        order_ref: meta.orderRef,
        notes: meta.notes,
      })
      .select(PUBLIC_COLUMNS)
      .single(),
    'Save manual claim'
  );
  await audit({ merchantId: req.merchantId, actor: 'merchant', action: 'evidence.manual_claim', entityType: 'evidence', entityId: evidence.id });
  res.status(201).json({ evidence });
}));

// Correct OCR mistakes before investigating. Locked once an investigation exists (history is preserved).
router.patch('/:id', asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id);
  const fields = fieldsSchema.parse(req.body);
  const meta = metaSchema.partial().parse(req.body);

  const existing = (await db.from('payment_evidence').select('id').eq('id', id).eq('merchant_id', req.merchantId).maybeSingle()).data;
  if (!existing) throw new HttpError(404, 'Evidence not found');
  const inv = (await db.from('investigations').select('id').eq('evidence_id', id).maybeSingle()).data;
  if (inv) throw new HttpError(409, 'This evidence is already under investigation and can no longer be edited');

  const update = { corrected_by_merchant: true };
  if ('amount' in fields) update.extracted_amount = fields.amount;
  if ('currency' in fields) update.extracted_currency = fields.currency;
  if ('reference' in fields) update.extracted_reference = fields.reference;
  if ('timestamp' in fields) update.extracted_timestamp = fields.timestamp;
  if (meta.claimant !== undefined) update.claimant = meta.claimant;
  if (meta.orderRef !== undefined) update.order_ref = meta.orderRef;
  if (meta.notes !== undefined) update.notes = meta.notes;

  const evidence = must(
    await db.from('payment_evidence').update(update).eq('id', id).eq('merchant_id', req.merchantId).select(PUBLIC_COLUMNS).single(),
    'Update evidence'
  );
  await audit({ merchantId: req.merchantId, actor: 'merchant', action: 'evidence.corrected', entityType: 'evidence', entityId: id, metadata: update });
  res.json({ evidence });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id);
  const evidence = (await db.from('payment_evidence').select(PUBLIC_COLUMNS).eq('id', id).eq('merchant_id', req.merchantId).maybeSingle()).data;
  if (!evidence) throw new HttpError(404, 'Evidence not found');
  res.json({ evidence });
}));

export default router;

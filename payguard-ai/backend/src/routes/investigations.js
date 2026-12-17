import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { db, must } from '../lib/db.js';
import { asyncHandler, HttpError, requireUuid } from '../lib/http.js';
import { runInvestigation } from '../services/investigator.js';
import { askAgent } from '../services/agent.js';
import { recordHistory, validateActionPayload } from '../services/actions.js';
import { ACTION_TYPES, INVESTIGATION_STATUSES, RECORD_TYPES } from '../services/recommend.js';
import { audit } from '../services/audit.js';

const router = Router();

const LIST_COLUMNS =
  'id,status,truth_result,risk_score,risk_level,ai_source,created_at,updated_at,evidence:payment_evidence(id,extracted_amount,extracted_currency,extracted_reference,claimant,file_name,source)';
const EVIDENCE_COLUMNS =
  'id,source,file_name,mime_type,file_size,ocr_provider,ocr_confidence,extracted_amount,extracted_currency,extracted_reference,extracted_timestamp,claimant,order_ref,notes,corrected_by_merchant,storage_path,created_at';
const TXN_COLUMNS = 'id,paypal_order_id,paypal_capture_id,amount,currency,status,description,payer_name,captured_at,created_at';

// Run the full pipeline for one piece of evidence.
router.post('/run', asyncHandler(async (req, res) => {
  const { evidenceId } = z.object({ evidenceId: z.string().uuid() }).parse(req.body);
  const { investigation, created } = await runInvestigation(req.merchantId, evidenceId);
  res.status(created ? 201 : 200).json({ investigation, created });
}));

router.get('/', asyncHandler(async (req, res) => {
  const q = z
    .object({
      status: z.enum(INVESTIGATION_STATUSES).optional(),
      limit: z.coerce.number().int().min(1).max(200).default(50),
      offset: z.coerce.number().int().min(0).default(0),
    })
    .parse(req.query);
  let query = db.from('investigations').select(LIST_COLUMNS).eq('merchant_id', req.merchantId).order('created_at', { ascending: false }).range(q.offset, q.offset + q.limit - 1);
  if (q.status) query = query.eq('status', q.status);
  res.json({ investigations: must(await query, 'List investigations') });
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id);
  const inv = (await db.from('investigations').select('*').eq('id', id).eq('merchant_id', req.merchantId).maybeSingle()).data;
  if (!inv) throw new HttpError(404, 'Investigation not found');

  const [evidence, txn, risk, actions] = await Promise.all([
    db.from('payment_evidence').select(EVIDENCE_COLUMNS).eq('id', inv.evidence_id).eq('merchant_id', req.merchantId).single(),
    inv.matched_transaction_id ? db.from('transactions').select(TXN_COLUMNS).eq('id', inv.matched_transaction_id).eq('merchant_id', req.merchantId).maybeSingle() : Promise.resolve({ data: null }),
    inv.risk_assessment_id ? db.from('risk_assessments').select('id,score,level,factors,inputs,rules_version,created_at').eq('id', inv.risk_assessment_id).eq('merchant_id', req.merchantId).maybeSingle() : Promise.resolve({ data: null }),
    db.from('investigation_actions').select('id,actor,action_type,payload,status,decision_note,decided_at,created_at').eq('investigation_id', id).eq('merchant_id', req.merchantId).order('created_at', { ascending: true }),
  ]);

  const ev = must(evidence, 'Load evidence');
  let screenshotUrl = null;
  if (ev.storage_path) {
    const signed = await db.storage.from(config.evidenceBucket).createSignedUrl(ev.storage_path, 300); // private, short-lived
    screenshotUrl = signed.data?.signedUrl || null;
  }
  const { storage_path, ...safeEvidence } = ev;

  res.json({
    investigation: inv,
    evidence: { ...safeEvidence, screenshotUrl },
    transaction: txn.data,
    risk: risk.data,
    actions: must(actions, 'Load actions'),
  });
}));

// Conversational assistant (FR-08).
router.post('/:id/chat', asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id);
  const { question } = z.object({ question: z.string().trim().min(1).max(1000) }).parse(req.body);
  const out = await askAgent({ merchantId: req.merchantId, investigationId: id, question });
  if (!out) throw new HttpError(404, 'Investigation not found');
  res.json(out);
}));

async function loadProposedAction(merchantId, investigationId, actionId) {
  const action = (await db.from('investigation_actions').select('*').eq('id', actionId).eq('investigation_id', investigationId).eq('merchant_id', merchantId).maybeSingle()).data;
  if (!action) throw new HttpError(404, 'Action not found');
  if (action.status !== 'PROPOSED') throw new HttpError(409, `Action already ${action.status.toLowerCase()}`);
  return action;
}

// Merchant approval: the only way a proposed action takes effect. Re-validated server-side.
router.post('/:id/actions/:actionId/approve', asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id);
  const actionId = requireUuid(req.params.actionId, 'action id');
  const body = z.object({ message: z.string().trim().max(1000).optional() }).parse(req.body ?? {});
  const action = await loadProposedAction(req.merchantId, id, actionId);

  const payload = validateActionPayload(
    action.action_type,
    action.action_type === ACTION_TYPES.SEND_CUSTOMER_MESSAGE && body.message ? { message: body.message } : action.payload
  );

  // Atomic claim so a double click / replay cannot execute twice.
  const claimed = (await db.from('investigation_actions').update({ status: 'APPROVED', payload, decided_at: new Date().toISOString() })
    .eq('id', actionId).eq('merchant_id', req.merchantId).eq('status', 'PROPOSED').select().maybeSingle()).data;
  if (!claimed) throw new HttpError(409, 'Action already decided');

  let finalStatus = 'EXECUTED';
  let result = {};
  if (action.action_type === ACTION_TYPES.SET_STATUS) {
    must(await db.from('investigations').update({ status: payload.status }).eq('id', id).eq('merchant_id', req.merchantId), 'Update status');
    result = { status: payload.status };
  } else if (action.action_type === ACTION_TYPES.SEND_CUSTOMER_MESSAGE) {
    // No email/WhatsApp integration in MVP: the approved message is recorded for the merchant to send.
    finalStatus = 'RECORDED';
    result = { message: payload.message, note: 'Approved and recorded. Copy it to send via your own channel.' };
  } else if (action.action_type === ACTION_TYPES.CREATE_CASE) {
    const { investigation } = await runInvestigation(req.merchantId, payload.evidence_id);
    result = { investigationId: investigation.id };
  }

  const done = must(await db.from('investigation_actions').update({ status: finalStatus }).eq('id', actionId).select().single(), 'Finalise action');
  await audit({ merchantId: req.merchantId, actor: 'merchant', action: 'action.approved', entityType: 'investigation_action', entityId: actionId, metadata: { type: action.action_type, investigation_id: id } });
  res.json({ action: done, result });
}));

router.post('/:id/actions/:actionId/reject', asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id);
  const actionId = requireUuid(req.params.actionId, 'action id');
  const { note } = z.object({ note: z.string().trim().max(300).optional() }).parse(req.body ?? {});
  await loadProposedAction(req.merchantId, id, actionId);
  const rejected = (await db.from('investigation_actions').update({ status: 'REJECTED', decision_note: note || null, decided_at: new Date().toISOString() })
    .eq('id', actionId).eq('merchant_id', req.merchantId).eq('status', 'PROPOSED').select().maybeSingle()).data;
  if (!rejected) throw new HttpError(409, 'Action already decided');
  await audit({ merchantId: req.merchantId, actor: 'merchant', action: 'action.rejected', entityType: 'investigation_action', entityId: actionId, metadata: { investigation_id: id } });
  res.json({ action: rejected });
}));

// Direct merchant status update (always an explicit merchant decision, always logged).
router.post('/:id/status', asyncHandler(async (req, res) => {
  const id = requireUuid(req.params.id);
  const { status, note } = z.object({ status: z.enum(INVESTIGATION_STATUSES), note: z.string().trim().max(300).optional() }).parse(req.body);
  const updated = (await db.from('investigations').update({ status }).eq('id', id).eq('merchant_id', req.merchantId).select().maybeSingle()).data;
  if (!updated) throw new HttpError(404, 'Investigation not found');
  await recordHistory({ merchantId: req.merchantId, investigationId: id, actor: 'merchant', type: RECORD_TYPES.STATUS_CHANGE, payload: { status, note: note || null } });
  await audit({ merchantId: req.merchantId, actor: 'merchant', action: 'investigation.status_changed', entityType: 'investigation', entityId: id, metadata: { status } });
  res.json({ investigation: updated });
}));

export default router;

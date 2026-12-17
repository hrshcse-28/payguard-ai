import { Router } from 'express';
import { db, must } from '../lib/db.js';
import { asyncHandler } from '../lib/http.js';
import { toCsv } from '../services/csv.js';
import { TRUTH_LABELS } from '../services/truthDecision.js';
import { audit } from '../services/audit.js';

const router = Router();
const send = (res, name, csv) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.send(csv);
};

router.get('/transactions.csv', asyncHandler(async (req, res) => {
  const rows = must(
    await db.from('transactions').select('created_at,paypal_order_id,paypal_capture_id,amount,currency,status,payer_name,payer_email,description')
      .eq('merchant_id', req.merchantId).order('created_at', { ascending: false }).limit(5000),
    'Export transactions'
  );
  await audit({ merchantId: req.merchantId, actor: 'merchant', action: 'export.transactions', metadata: { rows: rows.length } });
  send(res, 'transactions.csv', toCsv([
    { header: 'Created', value: 'created_at' }, { header: 'PayPal order ID', value: 'paypal_order_id' },
    { header: 'PayPal capture ID', value: 'paypal_capture_id' }, { header: 'Amount', value: 'amount' },
    { header: 'Currency', value: 'currency' }, { header: 'Status', value: 'status' },
    { header: 'Payer name', value: 'payer_name' }, { header: 'Payer email', value: 'payer_email' }, { header: 'Description', value: 'description' },
  ], rows));
}));

router.get('/investigations.csv', asyncHandler(async (req, res) => {
  const rows = must(
    await db.from('investigations')
      .select('created_at,status,truth_result,risk_score,risk_level,evidence:payment_evidence(extracted_amount,extracted_currency,extracted_reference,claimant,order_ref)')
      .eq('merchant_id', req.merchantId).order('created_at', { ascending: false }).limit(5000),
    'Export investigations'
  );
  await audit({ merchantId: req.merchantId, actor: 'merchant', action: 'export.investigations', metadata: { rows: rows.length } });
  send(res, 'investigations.csv', toCsv([
    { header: 'Created', value: 'created_at' }, { header: 'Case status', value: 'status' },
    { header: 'Verification result', value: (r) => TRUTH_LABELS[r.truth_result] || r.truth_result },
    { header: 'Risk score', value: 'risk_score' }, { header: 'Risk level', value: 'risk_level' },
    { header: 'Claimed amount', value: (r) => r.evidence?.extracted_amount }, { header: 'Claimed currency', value: (r) => r.evidence?.extracted_currency },
    { header: 'Reference', value: (r) => r.evidence?.extracted_reference }, { header: 'Customer', value: (r) => r.evidence?.claimant },
    { header: 'Order ID', value: (r) => r.evidence?.order_ref },
  ], rows));
}));

export default router;

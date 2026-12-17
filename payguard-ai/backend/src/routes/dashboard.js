import { Router } from 'express';
import { db, must } from '../lib/db.js';
import { asyncHandler } from '../lib/http.js';
import { buildActivity } from '../services/activity.js';

const router = Router();

router.get('/', asyncHandler(async (req, res) => {
  const m = req.merchantId;
  const [txns, invs, alerts, recent] = await Promise.all([
    db.from('transactions').select('amount,currency,status,created_at').eq('merchant_id', m).limit(5000),
    db.from('investigations').select('status,truth_result,risk_level,created_at').eq('merchant_id', m).limit(5000),
    db.from('alerts').select('id,type,severity,title,message,status,investigation_id,created_at').eq('merchant_id', m)
      .in('status', ['NEW', 'UNDER_REVIEW']).order('created_at', { ascending: false }).limit(8),
    db.from('transactions').select('id,paypal_order_id,amount,currency,status,payer_name,created_at').eq('merchant_id', m)
      .order('created_at', { ascending: false }).limit(8),
  ]);
  const t = must(txns, 'Dashboard transactions');
  const i = must(invs, 'Dashboard investigations');

  // Totals are per currency: never add different currencies together.
  const totals = {};
  for (const row of t) {
    if (row.status === 'COMPLETED') totals[row.currency] = (totals[row.currency] || 0) + Number(row.amount);
  }

  const riskDistribution = { LOW: 0, MEDIUM: 0, HIGH: 0 };
  for (const row of i) if (row.risk_level) riskDistribution[row.risk_level] += 1;

  res.json({
    stats: {
      totalTransactions: t.length,
      verifiedPayments: t.filter((x) => x.status === 'COMPLETED').length,
      unverifiedClaims: i.filter((x) => x.truth_result !== 'VERIFIED_MATCH').length,
      highRisk: riskDistribution.HIGH,
      pendingInvestigations: i.filter((x) => ['OPEN', 'UNDER_REVIEW', 'ON_HOLD'].includes(x.status)).length,
      totalValue: Object.entries(totals).map(([currency, total]) => ({ currency, total: Math.round(total * 100) / 100 })),
    },
    riskDistribution,
    activity: buildActivity({ payments: t.filter((x) => x.status === 'COMPLETED').map((x) => x.created_at), claims: i.map((x) => x.created_at) }),
    recentAlerts: must(alerts, 'Dashboard alerts'),
    recentTransactions: must(recent, 'Dashboard recent transactions'),
  });
}));

export default router;

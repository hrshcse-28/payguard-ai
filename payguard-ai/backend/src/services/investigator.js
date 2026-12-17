import { db, must } from '../lib/db.js';
import { HttpError } from '../lib/http.js';
import { audit } from './audit.js';
import { evaluateClaim } from './truthEngine.js';
import { calculateRisk } from './riskEngine.js';
import { recommendAction, suggestedStatus, ACTION_TYPES } from './recommend.js';
import { buildAlerts } from './alertRules.js';
import { generateReport } from './report.js';
import { proposeAction } from './actions.js';
import { TRUTH } from './truthDecision.js';

const DAY = 24 * 3600 * 1000;

async function loadHistory(merchantId, evidence) {
  const since24h = new Date(Date.now() - DAY).toISOString();
  const since30d = new Date(Date.now() - 30 * DAY).toISOString();
  const claimant = evidence.claimant;

  let unverified = db
    .from('investigations')
    .select('id,evidence:payment_evidence!inner(id,claimant)', { count: 'exact', head: true })
    .eq('merchant_id', merchantId)
    .neq('truth_result', TRUTH.VERIFIED_MATCH)
    .neq('evidence_id', evidence.id)
    .gte('created_at', since30d);
  let recent = db
    .from('payment_evidence')
    .select('id', { count: 'exact', head: true })
    .eq('merchant_id', merchantId)
    .gte('created_at', since24h);

  // Repeat-claim history is only meaningful per claimant; without one we cannot attribute it.
  if (claimant) {
    unverified = unverified.eq('evidence.claimant', claimant);
    recent = recent.eq('claimant', claimant);
  }
  const [u, r] = await Promise.all([claimant ? unverified : Promise.resolve({ count: 0 }), recent]);
  return { priorUnverifiedClaims: u.count || 0, claimsLast24h: r.count || 0 };
}

/**
 * Full MVP pipeline for one claim:
 * evidence -> Payment Truth Engine -> rule-based risk -> AI explanation -> proposals + alerts.
 * Idempotent per evidence row (one investigation per evidence).
 */
export async function runInvestigation(merchantId, evidenceId) {
  const evidence = (await db.from('payment_evidence').select('*').eq('id', evidenceId).eq('merchant_id', merchantId).maybeSingle()).data;
  if (!evidence) throw new HttpError(404, 'Evidence not found');

  const existing = (await db.from('investigations').select('*').eq('evidence_id', evidenceId).eq('merchant_id', merchantId).maybeSingle()).data;
  if (existing) return { investigation: existing, created: false };

  const truth = await evaluateClaim(merchantId, evidence);
  const history = await loadHistory(merchantId, evidence);
  const risk = calculateRisk({ truthResult: truth.result, flags: truth.flags, history });
  const recommendedAction = recommendAction(truth.result);

  const assessment = must(
    await db
      .from('risk_assessments')
      .insert({
        merchant_id: merchantId,
        evidence_id: evidenceId,
        score: risk.score,
        level: risk.level,
        factors: risk.factors,
        inputs: risk.inputs,
        rules_version: risk.rulesVersion,
      })
      .select('id')
      .single(),
    'Save risk assessment'
  );

  const { report, source, note } = await generateReport({ evidence, truth, risk, recommendedAction });

  const inserted = await db
    .from('investigations')
    .insert({
      merchant_id: merchantId,
      evidence_id: evidenceId,
      status: 'OPEN',
      truth_result: truth.result,
      truth_checks: truth.checks,
      matched_transaction_id: truth.record?.id ?? null,
      record_source: truth.recordSource,
      risk_assessment_id: assessment.id,
      risk_score: risk.score,
      risk_level: risk.level,
      ai_report: { ...report, recommended_action: recommendedAction, note: note || null },
      ai_source: source,
    })
    .select()
    .single();

  if (inserted.error) {
    if (inserted.error.code === '23505') {
      const again = must(await db.from('investigations').select('*').eq('evidence_id', evidenceId).eq('merchant_id', merchantId).single(), 'Load investigation');
      return { investigation: again, created: false };
    }
    throw new HttpError(500, 'Could not create investigation');
  }
  const investigation = inserted.data;

  // Proposals for the merchant to approve. The AI/backend never executes them itself.
  await proposeAction({ merchantId, investigationId: investigation.id, type: ACTION_TYPES.SET_STATUS, actor: 'agent', payload: { status: suggestedStatus(recommendedAction), reason: `Recommended after ${truth.result}` } });
  if (truth.result !== TRUTH.VERIFIED_MATCH && report.customer_message) {
    await proposeAction({ merchantId, investigationId: investigation.id, type: ACTION_TYPES.SEND_CUSTOMER_MESSAGE, actor: 'agent', payload: { message: report.customer_message } });
  }

  const alerts = buildAlerts({ truthResult: truth.result, risk });
  if (alerts.length) {
    await db.from('alerts').upsert(
      alerts.map((a) => ({ ...a, merchant_id: merchantId, investigation_id: investigation.id })),
      { onConflict: 'investigation_id,type', ignoreDuplicates: true }
    );
  }

  await audit({
    merchantId,
    actor: 'system',
    action: 'investigation.created',
    entityType: 'investigation',
    entityId: investigation.id,
    metadata: { truth_result: truth.result, risk_score: risk.score, ai_source: source, rules_version: risk.rulesVersion },
  });
  return { investigation, created: true };
}

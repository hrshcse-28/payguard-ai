import { db, must } from '../lib/db.js';
import { validateActionPayload } from './actionRules.js';

export { validateActionPayload };

/** Records an action as PROPOSED. Nothing executes until the merchant approves it. */
export async function proposeAction({ merchantId, investigationId, type, payload, actor = 'agent' }) {
  const clean = validateActionPayload(type, payload);
  return must(
    await db
      .from('investigation_actions')
      .insert({ merchant_id: merchantId, investigation_id: investigationId, actor, action_type: type, payload: clean, status: 'PROPOSED' })
      .select()
      .single(),
    'Propose action'
  );
}

/** Appends a non-actionable history record (tool call, chat turn, status change). */
export async function recordHistory({ merchantId, investigationId, actor, type, payload, status = 'RECORDED' }) {
  await db.from('investigation_actions').insert({
    merchant_id: merchantId,
    investigation_id: investigationId,
    actor,
    action_type: type,
    payload,
    status,
  });
}

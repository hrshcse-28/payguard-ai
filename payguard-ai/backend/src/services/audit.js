import { db } from '../lib/db.js';

/** Writes an audit log entry. Never throws: auditing must not break the main flow. */
export async function audit({ merchantId = null, actor = 'system', action, entityType = null, entityId = null, metadata = {} }) {
  try {
    const { error } = await db.from('audit_logs').insert({
      merchant_id: merchantId,
      actor,
      action,
      entity_type: entityType,
      entity_id: entityId ? String(entityId) : null,
      metadata,
    });
    if (error) console.error('[audit] insert failed:', error.message);
  } catch (err) {
    console.error('[audit] unexpected failure:', err.message);
  }
}

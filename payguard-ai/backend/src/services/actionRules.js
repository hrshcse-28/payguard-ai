// Pure allow-list validation for merchant-approvable actions (no I/O, no dependencies).
import { ACTION_TYPES, isValidStatus } from './recommend.js';

export class ActionValidationError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
    this.expose = true; // safe to show to the client
  }
}

/** Validates a proposed action payload against the allow-list. Throws on anything else. */
export function validateActionPayload(type, payload) {
  switch (type) {
    case ACTION_TYPES.SET_STATUS:
      if (!isValidStatus(payload?.status)) throw new ActionValidationError('Invalid status');
      return { status: payload.status, reason: String(payload.reason ?? '').slice(0, 300) };
    case ACTION_TYPES.SEND_CUSTOMER_MESSAGE: {
      const message = String(payload?.message ?? '').trim();
      if (!message) throw new ActionValidationError('Message is empty');
      return { message: message.slice(0, 1000) };
    }
    case ACTION_TYPES.CREATE_CASE:
      if (typeof payload?.evidence_id !== 'string') throw new ActionValidationError('evidence_id required');
      return { evidence_id: payload.evidence_id };
    default:
      throw new ActionValidationError(`Action type not permitted: ${type}`);
  }
}

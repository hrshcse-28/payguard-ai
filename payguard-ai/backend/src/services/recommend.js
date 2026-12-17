// Backend-authoritative recommendations and the allow-list of actions.
// The AI may EXPLAIN these, but it can never choose or widen them (PRD FR-06 / FR-09).
import { TRUTH } from './truthDecision.js';

export const RECOMMENDED_ACTIONS = Object.freeze({
  PROCEED_FULFILLMENT: 'PROCEED_FULFILLMENT',
  HOLD_FULFILLMENT: 'HOLD_FULFILLMENT',
  REQUEST_PAYMENT_CONFIRMATION: 'REQUEST_PAYMENT_CONFIRMATION',
  MANUAL_REVIEW: 'MANUAL_REVIEW',
});

export const RECOMMENDED_ACTION_LABELS = {
  PROCEED_FULFILLMENT: 'Payment verified: safe to proceed with fulfilment',
  HOLD_FULFILLMENT: 'Hold fulfilment until a valid payment is confirmed',
  REQUEST_PAYMENT_CONFIRMATION: 'Ask the customer for valid payment confirmation',
  MANUAL_REVIEW: 'Review manually before fulfilling',
};

export const INVESTIGATION_STATUSES = ['OPEN', 'UNDER_REVIEW', 'ON_HOLD', 'RESOLVED', 'CLOSED'];

// The ONLY action types that can ever exist. No refunds, cancellations, captures or blocking.
export const ACTION_TYPES = Object.freeze({
  SET_STATUS: 'SET_STATUS',
  SEND_CUSTOMER_MESSAGE: 'SEND_CUSTOMER_MESSAGE',
  CREATE_CASE: 'CREATE_CASE',
});
export const RECORD_TYPES = Object.freeze({ TOOL_CALL: 'AGENT_TOOL_CALL', CHAT_TURN: 'CHAT_TURN', STATUS_CHANGE: 'MERCHANT_STATUS_CHANGE' });

export function recommendAction(truthResult) {
  switch (truthResult) {
    case TRUTH.VERIFIED_MATCH:
      return RECOMMENDED_ACTIONS.PROCEED_FULFILLMENT;
    case TRUTH.AMOUNT_MISMATCH:
    case TRUTH.CURRENCY_MISMATCH:
    case TRUTH.NO_MATCHING_RECORD:
      return RECOMMENDED_ACTIONS.HOLD_FULFILLMENT;
    case TRUTH.INSUFFICIENT_EVIDENCE:
      return RECOMMENDED_ACTIONS.REQUEST_PAYMENT_CONFIRMATION;
    case TRUTH.DUPLICATE_REFERENCE:
    case TRUTH.MANUAL_REVIEW_REQUIRED:
    default:
      return RECOMMENDED_ACTIONS.MANUAL_REVIEW;
  }
}

export function suggestedStatus(action) {
  if (action === RECOMMENDED_ACTIONS.PROCEED_FULFILLMENT) return 'RESOLVED';
  if (action === RECOMMENDED_ACTIONS.HOLD_FULFILLMENT) return 'ON_HOLD';
  return 'UNDER_REVIEW';
}

export function isValidStatus(s) {
  return INVESTIGATION_STATUSES.includes(s);
}

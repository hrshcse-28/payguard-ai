// Display labels + colour tones shared across pages. Tones: ok | warn | danger | info | neutral.
export const TRUTH = {
  VERIFIED_MATCH: { label: 'Verified Match', tone: 'ok' },
  AMOUNT_MISMATCH: { label: 'Amount Mismatch', tone: 'danger' },
  CURRENCY_MISMATCH: { label: 'Currency Mismatch', tone: 'warn' },
  DUPLICATE_REFERENCE: { label: 'Duplicate Reference', tone: 'danger' },
  NO_MATCHING_RECORD: { label: 'No Matching Record', tone: 'warn' },
  INSUFFICIENT_EVIDENCE: { label: 'Insufficient Evidence', tone: 'neutral' },
  MANUAL_REVIEW_REQUIRED: { label: 'Manual Review Required', tone: 'info' },
};

export const RISK = { LOW: { label: 'Low risk', tone: 'ok' }, MEDIUM: { label: 'Medium risk', tone: 'warn' }, HIGH: { label: 'High risk', tone: 'danger' } };

export const TXN_STATUS = {
  CREATED: { label: 'Created', tone: 'neutral' },
  APPROVED: { label: 'Approved', tone: 'info' },
  PENDING: { label: 'Pending', tone: 'warn' },
  COMPLETED: { label: 'Completed', tone: 'ok' },
  DECLINED: { label: 'Declined', tone: 'danger' },
  REFUNDED: { label: 'Refunded', tone: 'neutral' },
  FAILED: { label: 'Failed', tone: 'danger' },
};

export const INV_STATUS = {
  OPEN: { label: 'Open', tone: 'info' },
  UNDER_REVIEW: { label: 'Under review', tone: 'warn' },
  ON_HOLD: { label: 'On hold', tone: 'danger' },
  RESOLVED: { label: 'Resolved', tone: 'ok' },
  CLOSED: { label: 'Closed', tone: 'neutral' },
};

export const ALERT_STATUS = {
  NEW: { label: 'New', tone: 'info' },
  UNDER_REVIEW: { label: 'Under review', tone: 'warn' },
  RESOLVED: { label: 'Resolved', tone: 'ok' },
  DISMISSED: { label: 'Dismissed', tone: 'neutral' },
};

export const SEVERITY = { LOW: 'ok', MEDIUM: 'warn', HIGH: 'danger' };

export const RECOMMENDED = {
  PROCEED_FULFILLMENT: { label: 'Safe to proceed with fulfilment', tone: 'ok' },
  HOLD_FULFILLMENT: { label: 'Hold fulfilment', tone: 'danger' },
  REQUEST_PAYMENT_CONFIRMATION: { label: 'Request payment confirmation', tone: 'warn' },
  MANUAL_REVIEW: { label: 'Review manually', tone: 'info' },
};

export const ACTION_LABELS = {
  SET_STATUS: 'Change case status',
  SEND_CUSTOMER_MESSAGE: 'Customer message',
  CREATE_CASE: 'Open investigation case',
  AGENT_TOOL_CALL: 'Agent used a tool',
  CHAT_TURN: 'Assistant conversation',
  MERCHANT_STATUS_CHANGE: 'Status changed by merchant',
};

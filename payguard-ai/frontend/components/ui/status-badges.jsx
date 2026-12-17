import { Badge } from './badge';
import { ALERT_STATUS, INV_STATUS, RISK, SEVERITY, TRUTH, TXN_STATUS } from '@/lib/labels';

export const TruthBadge = ({ value }) => <Badge tone={TRUTH[value]?.tone}>{TRUTH[value]?.label || value}</Badge>;
export const RiskBadge = ({ level, score }) =>
  level ? <Badge tone={RISK[level].tone}>{RISK[level].label}{score !== undefined && score !== null ? ` · ${score}` : ''}</Badge> : null;
export const TxnBadge = ({ value }) => <Badge tone={TXN_STATUS[value]?.tone}>{TXN_STATUS[value]?.label || value}</Badge>;
export const InvBadge = ({ value }) => <Badge tone={INV_STATUS[value]?.tone}>{INV_STATUS[value]?.label || value}</Badge>;
export const AlertBadge = ({ value }) => <Badge tone={ALERT_STATUS[value]?.tone}>{ALERT_STATUS[value]?.label || value}</Badge>;
export const SeverityBadge = ({ value }) => <Badge tone={SEVERITY[value]}>{value}</Badge>;

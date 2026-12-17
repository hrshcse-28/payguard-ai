'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { formatDate, formatMoney } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, Notice, PageHeader, PageLoading } from '@/components/ui/feedback';
import { InvBadge, RiskBadge, TruthBadge, TxnBadge } from '@/components/ui/status-badges';

const Row = ({ label, children }) => (
  <div className="flex flex-col gap-0.5 border-b py-3 last:border-0 sm:flex-row sm:items-center sm:justify-between">
    <dt className="text-sm text-muted-foreground">{label}</dt>
    <dd className="text-sm font-medium break-all sm:text-right">{children || '—'}</dd>
  </div>
);

export default function TransactionDetail() {
  const { id } = useParams();
  const { data, error, loading } = useLoad(() => api(`/transactions/${id}`), [id]);
  if (loading) return <PageLoading />;
  if (error) return <Notice kind="error">{error}</Notice>;
  const { transaction: t, investigations } = data;

  return (
    <>
      <Link href="/transactions" className="mb-3 inline-block text-sm text-primary hover:underline">← All transactions</Link>
      <PageHeader title={formatMoney(t.amount, t.currency)} description={t.description || 'PayPal payment'} actions={<TxnBadge value={t.status} />} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Payment record</CardTitle></CardHeader>
          <CardContent>
            <dl>
              <Row label="PayPal order ID"><span className="font-mono text-xs">{t.paypal_order_id}</span></Row>
              <Row label="PayPal capture ID">{t.paypal_capture_id && <span className="font-mono text-xs">{t.paypal_capture_id}</span>}</Row>
              <Row label="Payer">{t.payer_name}</Row>
              <Row label="Payer email">{t.payer_email}</Row>
              <Row label="Created">{formatDate(t.created_at)}</Row>
              <Row label="Captured">{formatDate(t.captured_at)}</Row>
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Related investigations</CardTitle></CardHeader>
          <CardContent>
            {investigations.length === 0 ? (
              <Empty title="None yet">Claims matched to this payment appear here.</Empty>
            ) : (
              <ul className="divide-y">
                {investigations.map((i) => (
                  <li key={i.id}>
                    <Link href={`/investigations/${i.id}`} className="flex flex-wrap items-center justify-between gap-2 py-3 hover:bg-muted/40">
                      <div className="flex flex-wrap items-center gap-2"><TruthBadge value={i.truth_result} /><RiskBadge level={i.risk_level} score={i.risk_score} /></div>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground"><InvBadge value={i.status} /> {formatDate(i.created_at, false)}</div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

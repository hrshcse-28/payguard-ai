'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { formatDate, formatMoney } from '@/lib/utils';
import { TXN_STATUS } from '@/lib/labels';
import { Card, CardContent } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { ExportButton } from '@/components/export-button';
import { Empty, Notice, PageHeader, PageLoading } from '@/components/ui/feedback';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { TxnBadge } from '@/components/ui/status-badges';

export default function TransactionsPage() {
  const [status, setStatus] = useState('');
  const { data, error, loading } = useLoad(() => api(`/transactions${status ? `?status=${status}` : ''}`), [status]);
  const [exportError, setExportError] = useState('');

  return (
    <>
      <PageHeader
        title="Transactions"
        description="Payment records sourced from PayPal."
        actions={
          <div className="flex items-center gap-2">
            <ExportButton path="/exports/transactions.csv" filename="transactions.csv" onError={setExportError} />
          <div className="w-44">
            <label htmlFor="status" className="sr-only">Filter by status</label>
            <Select id="status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {Object.entries(TXN_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Select>
          </div>
          </div>
        }
      />
      {exportError && <Notice kind="error" className="mb-4">{exportError}</Notice>}
      {loading && <PageLoading />}
      {error && <Notice kind="error">{error}</Notice>}
      {data && (data.transactions.length === 0 ? (
        <Empty title="No transactions">
          <Link href="/payments/new" className="text-primary hover:underline">Create a sandbox payment</Link> to see it here.
        </Empty>
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <THead><TR><TH>Date</TH><TH>PayPal order</TH><TH>Payer</TH><TH className="text-right">Amount</TH><TH>Status</TH></TR></THead>
              <TBody>
                {data.transactions.map((t) => (
                  <TR key={t.id}>
                    <TD className="whitespace-nowrap text-muted-foreground">{formatDate(t.created_at)}</TD>
                    <TD><Link href={`/transactions/${t.id}`} className="font-mono text-xs text-primary hover:underline">{t.paypal_order_id}</Link></TD>
                    <TD>{t.payer_name || <span className="text-muted-foreground">—</span>}</TD>
                    <TD className="text-right font-medium tabular-nums">{formatMoney(t.amount, t.currency)}</TD>
                    <TD><TxnBadge value={t.status} /></TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </CardContent>
        </Card>
      ))}
    </>
  );
}

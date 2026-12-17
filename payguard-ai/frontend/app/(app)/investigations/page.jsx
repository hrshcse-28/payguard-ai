'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { formatDate, formatMoney } from '@/lib/utils';
import { INV_STATUS } from '@/lib/labels';
import { Card, CardContent } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { ExportButton } from '@/components/export-button';
import { Empty, Notice, PageHeader, PageLoading } from '@/components/ui/feedback';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';
import { InvBadge, RiskBadge, TruthBadge } from '@/components/ui/status-badges';

export default function InvestigationsPage() {
  const [status, setStatus] = useState('');
  const { data, error, loading } = useLoad(() => api(`/investigations${status ? `?status=${status}` : ''}`), [status]);
  const [exportError, setExportError] = useState('');

  return (
    <>
      <PageHeader
        title="Investigations"
        description="Every verified claim, with its evidence, checks and history."
        actions={
          <div className="flex items-center gap-2">
            <ExportButton path="/exports/investigations.csv" filename="investigations.csv" onError={setExportError} />
          <div className="w-44">
            <label htmlFor="status" className="sr-only">Filter by status</label>
            <Select id="status" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              {Object.entries(INV_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Select>
          </div>
          </div>
        }
      />
      {exportError && <Notice kind="error" className="mb-4">{exportError}</Notice>}
      {loading && <PageLoading />}
      {error && <Notice kind="error">{error}</Notice>}
      {data && (data.investigations.length === 0 ? (
        <Empty title="No investigations yet"><Link href="/verify" className="text-primary hover:underline">Verify a payment claim</Link> to start one.</Empty>
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <THead><TR><TH>Date</TH><TH>Claim</TH><TH>Result</TH><TH>Risk</TH><TH>Status</TH></TR></THead>
              <TBody>
                {data.investigations.map((i) => (
                  <TR key={i.id}>
                    <TD className="whitespace-nowrap text-muted-foreground">{formatDate(i.created_at)}</TD>
                    <TD>
                      <Link href={`/investigations/${i.id}`} className="font-medium text-primary hover:underline">
                        {i.evidence?.extracted_amount != null ? formatMoney(i.evidence.extracted_amount, i.evidence.extracted_currency || 'USD') : 'Amount unknown'}
                      </Link>
                      <div className="font-mono text-xs text-muted-foreground">{i.evidence?.extracted_reference || 'no reference'}{i.evidence?.claimant ? ` · ${i.evidence.claimant}` : ''}</div>
                    </TD>
                    <TD><TruthBadge value={i.truth_result} /></TD>
                    <TD><RiskBadge level={i.risk_level} score={i.risk_score} /></TD>
                    <TD><InvBadge value={i.status} /></TD>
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

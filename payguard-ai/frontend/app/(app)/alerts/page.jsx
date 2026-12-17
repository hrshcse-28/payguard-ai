'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { formatDate } from '@/lib/utils';
import { ALERT_STATUS } from '@/lib/labels';
import { Card, CardContent } from '@/components/ui/card';
import { Select } from '@/components/ui/input';
import { Empty, Notice, PageHeader, PageLoading } from '@/components/ui/feedback';
import { SeverityBadge } from '@/components/ui/status-badges';

export default function AlertsPage() {
  const [filter, setFilter] = useState('');
  const { data, error, loading, reload } = useLoad(() => api(`/alerts${filter ? `?status=${filter}` : ''}`), [filter]);
  const [rowError, setRowError] = useState('');

  async function setStatus(id, status) {
    setRowError('');
    try { await api(`/alerts/${id}`, { method: 'PATCH', body: { status } }); await reload(); }
    catch (err) { setRowError(err.message); }
  }

  return (
    <>
      <PageHeader
        title="Fraud alerts"
        description="Flags raised by investigations. Each stays linked to its investigation record."
        actions={
          <div className="w-44">
            <label htmlFor="filter" className="sr-only">Filter by status</label>
            <Select id="filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="">All statuses</option>
              {Object.entries(ALERT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Select>
          </div>
        }
      />
      {rowError && <Notice kind="error" className="mb-4">{rowError}</Notice>}
      {loading && !data && <PageLoading />}
      {error && <Notice kind="error">{error}</Notice>}
      {data && (data.alerts.length === 0 ? (
        <Empty title="No alerts">Alerts appear when a claim can&apos;t be verified or looks risky.</Empty>
      ) : (
        <div className="space-y-3">
          {data.alerts.map((a) => (
            <Card key={a.id}>
              <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{a.title}</p>
                    <SeverityBadge value={a.severity} />
                  </div>
                  <p className="mt-0.5 text-sm text-muted-foreground">{a.message}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {formatDate(a.created_at)}
                    {a.investigation_id && <> · <Link href={`/investigations/${a.investigation_id}`} className="font-medium text-primary hover:underline">Open investigation</Link></>}
                  </p>
                </div>
                <div className="w-40">
                  <label htmlFor={`s-${a.id}`} className="sr-only">Alert status</label>
                  <Select id={`s-${a.id}`} value={a.status} onChange={(e) => setStatus(a.id, e.target.value)}>
                    {Object.entries(ALERT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </Select>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ))}
    </>
  );
}

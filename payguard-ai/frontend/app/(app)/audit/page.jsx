'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { formatDate } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Empty, Notice, PageHeader, PageLoading } from '@/components/ui/feedback';
import { Table, TBody, TD, TH, THead, TR } from '@/components/ui/table';

const PAGE = 50;
const ACTOR_TONE = { merchant: 'info', agent: 'warn', system: 'neutral', paypal_webhook: 'ok' };

function entityLink(l) {
  if (l.entity_type === 'investigation') return `/investigations/${l.entity_id}`;
  if (l.entity_type === 'transaction') return `/transactions/${l.entity_id}`;
  if (l.metadata?.investigation_id) return `/investigations/${l.metadata.investigation_id}`;
  return null;
}

export default function AuditPage() {
  const [page, setPage] = useState(0);
  const { data, error, loading } = useLoad(() => api(`/audit?limit=${PAGE}&offset=${page * PAGE}`), [page]);

  return (
    <>
      <PageHeader title="Audit log" description="A record of important activity: payments, evidence, AI actions, approvals and exports." />
      {loading && !data && <PageLoading />}
      {error && <Notice kind="error">{error}</Notice>}
      {data && (data.logs.length === 0 ? <Empty title="Nothing recorded yet" /> : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <THead><TR><TH>When</TH><TH>Actor</TH><TH>Action</TH><TH>Details</TH></TR></THead>
              <TBody>
                {data.logs.map((l) => {
                  const href = entityLink(l);
                  return (
                    <TR key={l.id}>
                      <TD className="whitespace-nowrap text-muted-foreground">{formatDate(l.created_at)}</TD>
                      <TD><Badge tone={ACTOR_TONE[l.actor] || 'neutral'}>{l.actor}</Badge></TD>
                      <TD className="font-mono text-xs">{l.action}</TD>
                      <TD className="max-w-xs truncate text-xs text-muted-foreground">
                        {href ? <Link href={href} className="text-primary hover:underline">{l.entity_type}</Link> : l.entity_type || ''}
                        {Object.keys(l.metadata || {}).length > 0 && <span title={JSON.stringify(l.metadata)}> · {Object.entries(l.metadata).slice(0, 2).map(([k, v]) => `${k}: ${typeof v === 'object' ? '…' : v}`).join(', ')}</span>}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </CardContent>
        </Card>
      ))}
      <div className="mt-4 flex items-center justify-between">
        <Button variant="outline" size="sm" disabled={page === 0 || loading} onClick={() => setPage((p) => p - 1)}>← Newer</Button>
        <span className="text-xs text-muted-foreground">Page {page + 1}</span>
        <Button variant="outline" size="sm" disabled={loading || (data && data.logs.length < PAGE)} onClick={() => setPage((p) => p + 1)}>Older →</Button>
      </div>
    </>
  );
}

'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { AlertTriangle, Check, CircleHelp, ListChecks, ShieldCheck, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { cn, formatDate, formatMoney } from '@/lib/utils';
import { ACTION_LABELS, INV_STATUS, RECOMMENDED, RISK } from '@/lib/labels';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, Textarea } from '@/components/ui/input';
import { Notice, PageHeader, PageLoading, Spinner } from '@/components/ui/feedback';
import { InvBadge, RiskBadge, TruthBadge } from '@/components/ui/status-badges';
import { ChatPanel } from '@/components/chat-panel';

const HISTORY_ONLY = ['AGENT_TOOL_CALL', 'CHAT_TURN', 'MERCHANT_STATUS_CHANGE'];

function BulletList({ items, icon: Icon, className }) {
  if (!items?.length) return <p className="text-sm text-muted-foreground">None.</p>;
  return (
    <ul className="space-y-1.5">
      {items.map((t, i) => (
        <li key={i} className="flex gap-2 text-sm"><Icon className={cn('mt-0.5 h-4 w-4 shrink-0', className)} aria-hidden /> <span>{t}</span></li>
      ))}
    </ul>
  );
}

function CompareRow({ label, claimed, actual, mismatch }) {
  return (
    <tr className="border-b last:border-0">
      <th scope="row" className="py-2.5 pr-3 text-left text-sm font-medium text-muted-foreground">{label}</th>
      <td className="py-2.5 pr-3 text-sm">{claimed ?? <span className="text-muted-foreground">not found</span>}</td>
      <td className={cn('py-2.5 text-sm', mismatch && 'font-semibold text-red-700')}>{actual ?? <span className="text-muted-foreground">—</span>}</td>
    </tr>
  );
}

function ProposedAction({ action, investigationId, onDone }) {
  const [message, setMessage] = useState(action.payload.message || '');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const isMsg = action.action_type === 'SEND_CUSTOMER_MESSAGE';

  async function decide(kind) {
    setBusy(kind); setError('');
    try {
      const out = await api(`/investigations/${investigationId}/actions/${action.id}/${kind}`, { method: 'POST', body: isMsg && kind === 'approve' ? { message } : {} });
      if (out.result?.note) setNote(out.result.note);
      onDone();
    } catch (err) { setError(err.message); setBusy(''); }
  }

  return (
    <div className="rounded-md border p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{ACTION_LABELS[action.action_type] || action.action_type}</p>
        <Badge tone="info">Proposed by {action.actor}</Badge>
      </div>
      {action.action_type === 'SET_STATUS' && (
        <p className="mt-1.5 text-sm">Set status to <strong>{INV_STATUS[action.payload.status]?.label}</strong>{action.payload.reason ? <span className="text-muted-foreground"> — {action.payload.reason}</span> : null}</p>
      )}
      {isMsg && (
        <div className="mt-2">
          <label htmlFor={`msg-${action.id}`} className="sr-only">Customer message</label>
          <Textarea id={`msg-${action.id}`} value={message} onChange={(e) => setMessage(e.target.value)} maxLength={1000} />
          <p className="mt-1 text-xs text-muted-foreground">Edit if you like. Approving records the message for you to send; PayGuard does not contact the customer.</p>
        </div>
      )}
      {action.action_type === 'CREATE_CASE' && <p className="mt-1.5 text-sm text-muted-foreground">Open an investigation for another claim.</p>}
      {error && <Notice kind="error" className="mt-2">{error}</Notice>}
      {note && <Notice kind="success" className="mt-2">{note}</Notice>}
      <div className="mt-3 flex gap-2">
        <Button size="sm" onClick={() => decide('approve')} disabled={!!busy || (isMsg && !message.trim())}>{busy === 'approve' ? <Spinner /> : <Check className="h-4 w-4" />} Approve</Button>
        <Button size="sm" variant="outline" onClick={() => decide('reject')} disabled={!!busy}>{busy === 'reject' ? <Spinner /> : <X className="h-4 w-4" />} Reject</Button>
      </div>
    </div>
  );
}

export default function InvestigationDetail() {
  const { id } = useParams();
  const { data, error, loading, reload } = useLoad(() => api(`/investigations/${id}`), [id]);
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusError, setStatusError] = useState('');

  if (loading && !data) return <PageLoading />;
  if (error) return <Notice kind="error">{error}</Notice>;

  const { investigation: inv, evidence, transaction, risk, actions } = data;
  const report = inv.ai_report || {};
  const rec = RECOMMENDED[report.recommended_action];
  const proposed = actions.filter((a) => a.status === 'PROPOSED' && !HISTORY_ONLY.includes(a.action_type));
  const history = actions.filter((a) => a.status !== 'PROPOSED' && a.action_type !== 'CHAT_TURN' && a.action_type !== 'AGENT_TOOL_CALL');
  const chatTurns = actions.filter((a) => a.action_type === 'CHAT_TURN').map((a) => ({ q: a.payload.question, a: a.payload.answer, source: a.payload.source }));

  const claimedAmount = evidence.extracted_amount != null ? formatMoney(evidence.extracted_amount, evidence.extracted_currency || 'USD') : null;
  const amountMismatch = transaction && evidence.extracted_amount != null && Math.abs(Number(transaction.amount) - Number(evidence.extracted_amount)) >= 0.005;
  const currencyMismatch = transaction && evidence.extracted_currency && transaction.currency !== evidence.extracted_currency;
  const checks = inv.truth_checks || [];

  async function changeStatus(status) {
    setStatusBusy(true); setStatusError('');
    try { await api(`/investigations/${id}/status`, { method: 'POST', body: { status } }); await reload(); }
    catch (err) { setStatusError(err.message); } finally { setStatusBusy(false); }
  }

  return (
    <>
      <Link href="/investigations" className="mb-3 inline-block text-sm text-primary hover:underline">← All investigations</Link>
      <PageHeader
        title={claimedAmount ? `Claim for ${claimedAmount}` : 'Payment claim'}
        description={`Opened ${formatDate(inv.created_at)}${evidence.claimant ? ` · ${evidence.claimant}` : ''}${evidence.order_ref ? ` · order ${evidence.order_ref}` : ''}`}
        actions={
          <div className="flex items-center gap-2">
            <label htmlFor="inv-status" className="sr-only">Case status</label>
            <Select id="inv-status" className="w-40" value={inv.status} disabled={statusBusy} onChange={(e) => changeStatus(e.target.value)}>
              {Object.entries(INV_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </Select>
          </div>
        }
      />
      {statusError && <Notice kind="error" className="mb-4">{statusError}</Notice>}

      {/* Verdict */}
      <Card className="mb-6">
        <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-3 p-5">
          <div><p className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Payment verification</p><div className="scale-110 origin-left"><TruthBadge value={inv.truth_result} /></div></div>
          <div><p className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Risk (rule-based)</p><RiskBadge level={inv.risk_level} score={inv.risk_score} /></div>
          <div><p className="mb-1 text-xs uppercase tracking-wide text-muted-foreground">Case</p><InvBadge value={inv.status} /></div>
          {rec && (
            <div className="min-w-[220px] flex-1 rounded-md border bg-accent/50 p-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Recommended next step</p>
              <p className="mt-0.5 flex items-center gap-2 font-medium"><ShieldCheck className="h-4 w-4 text-primary" aria-hidden /> {rec.label}</p>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          {/* AI report */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>Investigation report</CardTitle>
                <Badge tone={inv.ai_source === 'gemini' ? 'info' : 'neutral'}>{inv.ai_source === 'gemini' ? 'Explained by Gemini' : 'Deterministic summary'}</Badge>
              </div>
              <CardDescription>{report.summary}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {report.note && <Notice kind="info">{report.note}</Notice>}
              <section><h4 className="mb-2 text-sm font-semibold">Verified facts</h4><BulletList items={report.verified_facts} icon={Check} className="text-emerald-600" /></section>
              <section><h4 className="mb-2 text-sm font-semibold">Suspected risks</h4><BulletList items={report.suspected_risks} icon={AlertTriangle} className="text-amber-600" /></section>
              <section><h4 className="mb-2 text-sm font-semibold">Missing information</h4><BulletList items={report.missing_information} icon={CircleHelp} className="text-slate-500" /></section>
              <section><h4 className="mb-2 text-sm font-semibold">Suggested next steps</h4><BulletList items={report.next_steps} icon={ListChecks} className="text-primary" /></section>
              <p className="text-xs text-muted-foreground">Facts come from your PayPal records and backend checks. Risk is a rule-based indicator for review, not a fraud probability, and a missing record is not proof of fraud.</p>
            </CardContent>
          </Card>

          {/* Comparison */}
          <Card>
            <CardHeader>
              <CardTitle>Claim vs PayPal record</CardTitle>
              <CardDescription>{transaction ? `Record source: ${inv.record_source === 'paypal_live' ? 'PayPal (live lookup)' : 'your PayPal transactions'}` : 'No matching PayPal record was found.'}</CardDescription>
            </CardHeader>
            <CardContent>
              <table className="w-full">
                <thead><tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground"><th className="pb-2 font-medium"><span className="sr-only">Field</span></th><th className="pb-2 font-medium">Claimed</th><th className="pb-2 font-medium">PayPal</th></tr></thead>
                <tbody>
                  <CompareRow label="Amount" claimed={evidence.extracted_amount != null ? Number(evidence.extracted_amount).toFixed(2) : null} actual={transaction ? Number(transaction.amount).toFixed(2) : null} mismatch={amountMismatch} />
                  <CompareRow label="Currency" claimed={evidence.extracted_currency} actual={transaction?.currency} mismatch={currencyMismatch} />
                  <CompareRow label="Reference" claimed={evidence.extracted_reference && <span className="font-mono text-xs break-all">{evidence.extracted_reference}</span>} actual={transaction && <span className="font-mono text-xs break-all">{transaction.paypal_capture_id || transaction.paypal_order_id}</span>} />
                  <CompareRow label="Status" claimed="—" actual={transaction?.status} />
                  <CompareRow label="Time" claimed={evidence.extracted_timestamp ? formatDate(evidence.extracted_timestamp) : null} actual={transaction ? formatDate(transaction.captured_at || transaction.created_at) : null} />
                </tbody>
              </table>
              {transaction?.id && <Link href={`/transactions/${transaction.id}`} className="mt-3 inline-block text-sm font-medium text-primary hover:underline">View transaction →</Link>}
              <h4 className="mb-2 mt-5 text-sm font-semibold">Checks performed</h4>
              <ul className="space-y-1.5">
                {checks.map((c, i) => (
                  <li key={i} className="flex gap-2 text-sm">
                    {c.passed ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-label="Passed" /> : <X className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-label="Failed" />}
                    <span>{c.detail}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          {/* Risk */}
          {risk && (
            <Card>
              <CardHeader>
                <CardTitle>Risk assessment</CardTitle>
                <CardDescription>Deterministic rules v{risk.rules_version}. The same inputs always give the same score.</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="mb-4 flex items-center gap-3">
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted" role="img" aria-label={`Risk score ${risk.score} out of 100`}>
                    <div className={cn('h-full rounded-full', risk.level === 'HIGH' ? 'bg-red-500' : risk.level === 'MEDIUM' ? 'bg-amber-500' : 'bg-emerald-500')} style={{ width: `${risk.score}%` }} />
                  </div>
                  <span className="text-sm font-semibold tabular-nums">{risk.score}/100 · {RISK[risk.level].label}</span>
                </div>
                {risk.factors.length === 0 ? <p className="text-sm text-muted-foreground">No risk indicators applied.</p> : (
                  <ul className="divide-y">
                    {risk.factors.map((f) => (
                      <li key={f.id} className="flex justify-between py-2 text-sm"><span>{f.label}</span><span className="font-medium tabular-nums">{f.points > 0 ? `+${f.points}` : 'info'}</span></li>
                    ))}
                  </ul>
                )}
                <details className="mt-3 text-xs text-muted-foreground">
                  <summary className="cursor-pointer">Rule inputs (stored for audit)</summary>
                  <pre className="mt-2 overflow-x-auto rounded-md bg-muted p-3">{JSON.stringify(risk.inputs, null, 2)}</pre>
                </details>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="space-y-6 lg:col-span-2">
          {/* Approvals */}
          <Card>
            <CardHeader>
              <CardTitle>Needs your approval</CardTitle>
              <CardDescription>You stay in control: nothing below happens until you approve it.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {proposed.length === 0 ? <p className="text-sm text-muted-foreground">No pending recommendations.</p>
                : proposed.map((a) => <ProposedAction key={a.id} action={a} investigationId={id} onDone={reload} />)}
            </CardContent>
          </Card>

          {/* Evidence */}
          <Card>
            <CardHeader><CardTitle>Evidence</CardTitle><CardDescription>{evidence.source === 'screenshot' ? evidence.file_name : 'Manually entered claim'}</CardDescription></CardHeader>
            <CardContent className="space-y-3">
              {evidence.screenshotUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={evidence.screenshotUrl} alt="Uploaded payment screenshot" className="max-h-72 w-full rounded-md border object-contain" />
              )}
              <p className="text-xs text-muted-foreground">
                {evidence.corrected_by_merchant ? 'Details were corrected by you after OCR. ' : ''}
                {evidence.ocr_confidence != null ? `OCR confidence ${Math.round(evidence.ocr_confidence)}%. ` : ''}
                OCR reads text only; it cannot tell whether an image is authentic.
              </p>
              {evidence.notes && <p className="rounded-md bg-muted p-2 text-sm">{evidence.notes}</p>}
            </CardContent>
          </Card>

          {/* Chat */}
          <Card>
            <CardHeader><CardTitle>Ask the investigation assistant</CardTitle></CardHeader>
            <CardContent><ChatPanel investigationId={id} initialTurns={chatTurns} onProposed={reload} /></CardContent>
          </Card>

          {/* History */}
          <Card>
            <CardHeader><CardTitle>Action history</CardTitle></CardHeader>
            <CardContent>
              {history.length === 0 ? <p className="text-sm text-muted-foreground">No decisions recorded yet.</p> : (
                <ol className="space-y-3 border-l pl-4">
                  {history.map((a) => (
                    <li key={a.id} className="relative text-sm">
                      <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-primary" aria-hidden />
                      <p className="font-medium">
                        {ACTION_LABELS[a.action_type] || a.action_type}
                        {a.action_type === 'SET_STATUS' && ` → ${INV_STATUS[a.payload.status]?.label}`}
                        {a.action_type === 'MERCHANT_STATUS_CHANGE' && ` → ${INV_STATUS[a.payload.status]?.label}`}
                      </p>
                      <p className="text-xs text-muted-foreground">{a.status.toLowerCase()} · {a.actor} · {formatDate(a.decided_at || a.created_at)}</p>
                      {a.action_type === 'SEND_CUSTOMER_MESSAGE' && a.status !== 'REJECTED' && <p className="mt-1 rounded-md bg-muted p-2 text-xs">{a.payload.message}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}

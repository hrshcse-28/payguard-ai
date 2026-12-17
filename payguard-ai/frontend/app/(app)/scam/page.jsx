'use client';
import { useState } from 'react';
import { AlertTriangle, Link2, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label, Textarea } from '@/components/ui/input';
import { Notice, PageHeader, Spinner } from '@/components/ui/feedback';
import { Badge } from '@/components/ui/badge';

const LEVEL = { LOW: ['ok', 'Few warning signs'], MEDIUM: ['warn', 'Some warning signs'], HIGH: ['danger', 'Many warning signs'] };

export default function ScamPage() {
  const [text, setText] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function analyze(e) {
    e.preventDefault();
    setBusy(true); setError(''); setResult(null);
    try { setResult(await api('/scam/analyze', { method: 'POST', body: { text } })); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader title="Scam message analyzer" description="Paste a suspicious SMS, email or payment message. Links are read as text and never opened." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Message</CardTitle><CardDescription>Optional helper. Results are indicators, not a verdict.</CardDescription></CardHeader>
          <CardContent>
            <form onSubmit={analyze} className="space-y-4">
              <div>
                <Label htmlFor="msg">Message text</Label>
                <Textarea id="msg" value={text} onChange={(e) => setText(e.target.value)} maxLength={5000} className="min-h-[200px]" required minLength={5} />
              </div>
              {error && <Notice kind="error">{error}</Notice>}
              <Button type="submit" disabled={busy || text.trim().length < 5}>{busy && <Spinner />} Analyze</Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Findings</CardTitle></CardHeader>
          <CardContent>
            {!result ? <p className="text-sm text-muted-foreground">Results will appear here.</p> : (
              <div className="space-y-5">
                <Badge tone={LEVEL[result.level][0]} className="text-sm">{LEVEL[result.level][1]}</Badge>
                {result.indicators.length > 0 && (
                  <section>
                    <h4 className="mb-2 text-sm font-semibold">Suspicious wording</h4>
                    <ul className="space-y-1.5">{result.indicators.map((i) => <li key={i.id} className="flex gap-2 text-sm"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden />{i.text}</li>)}</ul>
                  </section>
                )}
                {result.urls.length > 0 && (
                  <section>
                    <h4 className="mb-2 text-sm font-semibold">Links found</h4>
                    <ul className="space-y-2">
                      {result.urls.map((u) => (
                        <li key={u.url} className="rounded-md border p-2.5 text-sm">
                          <p className="flex items-center gap-2 break-all font-mono text-xs"><Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden />{u.url}</p>
                          {u.issues.length ? <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-muted-foreground">{u.issues.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="mt-1 text-xs text-muted-foreground">No obvious issues in the address itself.</p>}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {result.indicators.length === 0 && result.urls.every((u) => u.issues.length === 0) && <p className="text-sm text-muted-foreground">No common scam patterns detected. That doesn&apos;t guarantee the message is safe.</p>}
                <section>
                  <h4 className="mb-2 text-sm font-semibold">Stay safe</h4>
                  <ul className="space-y-1.5">{result.recommendations.map((r) => <li key={r} className="flex gap-2 text-sm"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />{r}</li>)}</ul>
                </section>
                <p className="text-xs text-muted-foreground">{result.disclaimer}</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

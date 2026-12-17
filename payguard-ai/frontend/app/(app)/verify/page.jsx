'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { FileImage, PenLine } from 'lucide-react';
import { api } from '@/lib/api';
import { cn, formatDate } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label, Textarea } from '@/components/ui/input';
import { Notice, PageHeader, Spinner } from '@/components/ui/feedback';

const MAX_BYTES = 5 * 1024 * 1024;
const ACCEPT = 'image/png,image/jpeg,image/webp';

const toNumberOrNull = (v) => (String(v).trim() === '' ? null : Number(v));
const toStrOrNull = (v) => (String(v).trim() === '' ? null : String(v).trim());

export default function VerifyPage() {
  const router = useRouter();
  const [tab, setTab] = useState('screenshot');
  const [meta, setMeta] = useState({ claimant: '', orderRef: '', notes: '' });
  const [file, setFile] = useState(null);
  const [manual, setManual] = useState({ amount: '', currency: 'USD', reference: '' });
  const [evidence, setEvidence] = useState(null); // set after upload -> review step
  const [review, setReview] = useState({ amount: '', currency: '', reference: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const setM = (k) => (e) => setMeta((m) => ({ ...m, [k]: e.target.value }));

  function pickFile(e) {
    const f = e.target.files?.[0];
    setError('');
    if (!f) return setFile(null);
    if (!ACCEPT.split(',').includes(f.type)) { setFile(null); return setError('Please choose a PNG, JPEG or WebP image.'); }
    if (f.size > MAX_BYTES) { setFile(null); return setError('That file is larger than 5 MB.'); }
    setFile(f);
  }

  const metaPayload = () => ({ claimant: meta.claimant.trim() || undefined, orderRef: meta.orderRef.trim() || undefined, notes: meta.notes.trim() || undefined });

  async function upload(e) {
    e.preventDefault();
    if (!file) return setError('Choose a screenshot first.');
    setBusy(true); setError('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      Object.entries(metaPayload()).forEach(([k, v]) => v && fd.append(k, v));
      const { evidence: ev } = await api('/evidence', { method: 'POST', body: fd });
      setEvidence(ev);
      setReview({
        amount: ev.extracted_amount ?? '',
        currency: ev.extracted_currency ?? '',
        reference: ev.extracted_reference ?? '',
      });
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  async function runInvestigation(evidenceId) {
    const { investigation } = await api('/investigations/run', { method: 'POST', body: { evidenceId } });
    router.push(`/investigations/${investigation.id}`);
  }

  async function submitReview() {
    setBusy(true); setError('');
    try {
      const changed =
        String(review.amount) !== String(evidence.extracted_amount ?? '') ||
        review.currency.toUpperCase() !== (evidence.extracted_currency ?? '') ||
        review.reference.toUpperCase() !== (evidence.extracted_reference ?? '');
      if (changed) {
        await api(`/evidence/${evidence.id}`, {
          method: 'PATCH',
          body: { amount: toNumberOrNull(review.amount), currency: toStrOrNull(review.currency), reference: toStrOrNull(review.reference) },
        });
      }
      await runInvestigation(evidence.id);
    } catch (err) { setError(err.message); setBusy(false); }
  }

  async function submitManual(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const { evidence: ev } = await api('/evidence/manual', {
        method: 'POST',
        body: { amount: toNumberOrNull(manual.amount), currency: toStrOrNull(manual.currency), reference: toStrOrNull(manual.reference), ...metaPayload() },
      });
      await runInvestigation(ev.id);
    } catch (err) { setError(err.message); setBusy(false); }
  }

  const metaFields = (
    <div className="grid gap-4 sm:grid-cols-2">
      <div>
        <Label htmlFor="claimant">Customer name or handle</Label>
        <Input id="claimant" value={meta.claimant} onChange={setM('claimant')} maxLength={120} placeholder="e.g. @jane_buys" />
      </div>
      <div>
        <Label htmlFor="orderRef">Your order ID (optional)</Label>
        <Input id="orderRef" value={meta.orderRef} onChange={setM('orderRef')} maxLength={80} />
      </div>
      <div className="sm:col-span-2">
        <Label htmlFor="notes">Notes (optional)</Label>
        <Textarea id="notes" value={meta.notes} onChange={setM('notes')} maxLength={500} className="min-h-[64px]" />
      </div>
    </div>
  );

  // ---- Step 2: review extracted fields ----
  if (evidence) {
    const unread = !review.amount && !review.reference;
    return (
      <>
        <PageHeader title="Review extracted details" description="OCR can misread text. Correct anything that looks wrong, then verify against PayPal." />
        <Card className="max-w-2xl">
          <CardContent className="space-y-4 pt-5">
            {unread && <Notice kind="warn">We couldn&apos;t read an amount or reference from this image. You can enter them by hand, or continue and the result will be &ldquo;Insufficient Evidence&rdquo;.</Notice>}
            <div className="grid gap-4 sm:grid-cols-3">
              <div><Label htmlFor="r-amount">Amount</Label><Input id="r-amount" inputMode="decimal" value={review.amount} onChange={(e) => setReview((r) => ({ ...r, amount: e.target.value }))} /></div>
              <div><Label htmlFor="r-cur">Currency</Label><Input id="r-cur" maxLength={3} value={review.currency} onChange={(e) => setReview((r) => ({ ...r, currency: e.target.value.toUpperCase() }))} /></div>
              <div><Label htmlFor="r-ref">Transaction reference</Label><Input id="r-ref" className="font-mono" value={review.reference} onChange={(e) => setReview((r) => ({ ...r, reference: e.target.value.toUpperCase() }))} /></div>
            </div>
            <p className="text-xs text-muted-foreground">
              Detected time on image: {formatDate(evidence.extracted_timestamp)}
              {evidence.ocr_confidence != null && ` · OCR confidence ${Math.round(evidence.ocr_confidence)}%`}
            </p>
            <Notice kind="info">A screenshot is never proof of payment. PayGuard compares these details with your real PayPal records.</Notice>
            {error && <Notice kind="error">{error}</Notice>}
            <div className="flex gap-3">
              <Button onClick={submitReview} disabled={busy}>{busy && <Spinner />} Verify against PayPal</Button>
              <Button variant="outline" onClick={() => { setEvidence(null); setFile(null); setError(''); }} disabled={busy}>Start over</Button>
            </div>
          </CardContent>
        </Card>
      </>
    );
  }

  // ---- Step 1: provide the claim ----
  return (
    <>
      <PageHeader title="Verify a payment claim" description="Upload the customer's screenshot, or enter the payment details they gave you." />
      <div role="tablist" aria-label="Claim type" className="mb-4 inline-flex rounded-lg border bg-card p-1">
        {[['screenshot', 'Screenshot', FileImage], ['manual', 'Enter details', PenLine]].map(([key, label, Icon]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => { setTab(key); setError(''); }}
            className={cn('flex items-center gap-2 rounded-md px-4 py-1.5 text-sm font-medium', tab === key ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
          >
            <Icon className="h-4 w-4" aria-hidden /> {label}
          </button>
        ))}
      </div>

      <Card className="max-w-2xl">
        <CardHeader>
          <CardTitle>{tab === 'screenshot' ? 'Payment screenshot' : 'Payment details from the customer'}</CardTitle>
          <CardDescription>{tab === 'screenshot' ? 'PNG, JPEG or WebP up to 5 MB. Stored privately.' : 'Use this when the customer only typed a transaction ID or amount.'}</CardDescription>
        </CardHeader>
        <CardContent>
          {tab === 'screenshot' ? (
            <form onSubmit={upload} className="space-y-4">
              <div>
                <Label htmlFor="file">Screenshot</Label>
                <input id="file" type="file" accept={ACCEPT} onChange={pickFile}
                  className="block w-full cursor-pointer rounded-md border bg-card text-sm file:mr-3 file:cursor-pointer file:border-0 file:bg-accent file:px-4 file:py-2.5 file:text-sm file:font-medium file:text-accent-foreground" />
                {file && <p className="mt-1 text-xs text-muted-foreground">{file.name} · {(file.size / 1024).toFixed(0)} KB</p>}
              </div>
              {metaFields}
              {error && <Notice kind="error">{error}</Notice>}
              <Button type="submit" disabled={busy || !file}>{busy && <Spinner />} {busy ? 'Reading screenshot…' : 'Upload and extract'}</Button>
            </form>
          ) : (
            <form onSubmit={submitManual} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div><Label htmlFor="m-amount">Amount</Label><Input id="m-amount" inputMode="decimal" value={manual.amount} onChange={(e) => setManual((m) => ({ ...m, amount: e.target.value }))} /></div>
                <div><Label htmlFor="m-cur">Currency</Label><Input id="m-cur" maxLength={3} value={manual.currency} onChange={(e) => setManual((m) => ({ ...m, currency: e.target.value.toUpperCase() }))} /></div>
                <div><Label htmlFor="m-ref">Transaction reference</Label><Input id="m-ref" className="font-mono" value={manual.reference} onChange={(e) => setManual((m) => ({ ...m, reference: e.target.value.toUpperCase() }))} /></div>
              </div>
              {metaFields}
              {error && <Notice kind="error">{error}</Notice>}
              <Button type="submit" disabled={busy}>{busy && <Spinner />} Verify against PayPal</Button>
            </form>
          )}
        </CardContent>
      </Card>
    </>
  );
}

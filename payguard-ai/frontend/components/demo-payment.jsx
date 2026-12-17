'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { formatMoney } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label, Select } from '@/components/ui/input';
import { Notice, PageHeader, Spinner } from '@/components/ui/feedback';

// LOCAL MODE only: creates a clearly-labelled DEMO completed payment (not a real PayPal payment).
export function DemoPayment() {
  const [form, setForm] = useState({ amount: '49.99', currency: 'USD', description: '' });
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const valid = Number(form.amount) > 0 && Number(form.amount) <= 100000;

  async function create(e) {
    e.preventDefault();
    setBusy(true); setError(''); setResult(null);
    try {
      const { transaction } = await api('/payments/demo', { method: 'POST', body: { amount: Number(form.amount), currency: form.currency, description: form.description || undefined } });
      setResult(transaction);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <>
      <PageHeader title="New payment (demo)" description="Local demo mode: PayPal isn't connected, so this records a demo payment you can then verify claims against." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Demo payment</CardTitle><CardDescription>Not a real payment. It is labelled as demo data.</CardDescription></CardHeader>
          <CardContent>
            <form onSubmit={create} className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2"><Label htmlFor="amount">Amount</Label><Input id="amount" inputMode="decimal" value={form.amount} onChange={set('amount')} /></div>
                <div><Label htmlFor="cur">Currency</Label><Select id="cur" value={form.currency} onChange={set('currency')}>{['USD', 'EUR', 'GBP', 'INR', 'AUD', 'CAD'].map((c) => <option key={c}>{c}</option>)}</Select></div>
              </div>
              <div><Label htmlFor="desc">Description (optional)</Label><Input id="desc" maxLength={100} value={form.description} onChange={set('description')} /></div>
              {error && <Notice kind="error">{error}</Notice>}
              <Button type="submit" disabled={busy || !valid}>{busy && <Spinner />} Create demo payment</Button>
            </form>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Result</CardTitle></CardHeader>
          <CardContent>
            {result ? (
              <div className="space-y-3 text-sm">
                <Notice kind="success">Demo payment recorded as Completed.</Notice>
                <div className="flex justify-between"><span className="text-muted-foreground">Amount</span><span className="font-medium">{formatMoney(result.amount, result.currency)}</span></div>
                <div>
                  <p className="text-muted-foreground">Use this as the transaction reference when verifying a claim:</p>
                  <p className="mt-1 select-all break-all rounded-md bg-muted p-2 font-mono text-xs">{result.paypal_capture_id}</p>
                </div>
                <div className="flex gap-4">
                  <Link href="/verify" className="font-medium text-primary hover:underline">Verify a claim →</Link>
                  <Link href={`/transactions/${result.id}`} className="font-medium text-primary hover:underline">View transaction</Link>
                </div>
              </div>
            ) : <p className="text-sm text-muted-foreground">Create a payment, then go to <strong>Verify a claim</strong> and enter its reference (a match), or a made-up one (no match), or the same one twice (duplicate).</p>}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

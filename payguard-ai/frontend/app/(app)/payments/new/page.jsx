'use client';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { PayPalButtons, PayPalScriptProvider } from '@paypal/react-paypal-js';
import { api } from '@/lib/api';
import { formatMoney } from '@/lib/utils';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Label, Select } from '@/components/ui/input';
import { Notice, PageHeader } from '@/components/ui/feedback';
import { TxnBadge } from '@/components/ui/status-badges';
import { LOCAL_MODE } from '@/lib/supabase';
import { DemoPayment } from '@/components/demo-payment';

const CURRENCIES = ['USD', 'EUR', 'GBP', 'AUD', 'CAD'];

export default function NewPaymentPage() {
  const clientId = process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID;
  const [form, setForm] = useState({ amount: '25.00', currency: 'USD', description: '' });
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const latest = useRef(form);
  latest.current = form;

  const amountNum = Number(form.amount);
  const valid = Number.isFinite(amountNum) && amountNum > 0 && amountNum <= 100000;
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  if (!clientId && LOCAL_MODE) return <DemoPayment />;

  if (!clientId) {
    return (
      <>
        <PageHeader title="New payment" />
        <Notice kind="warn">Set <code>NEXT_PUBLIC_PAYPAL_CLIENT_ID</code> (your PayPal Sandbox client ID) in the frontend environment to enable checkout.</Notice>
      </>
    );
  }

  return (
    <>
      <PageHeader title="New payment" description="Create a PayPal Sandbox payment. The backend captures it and PayPal's response decides its status." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Payment details</CardTitle>
            <CardDescription>Approve with a PayPal Sandbox buyer account.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <Label htmlFor="amount">Amount</Label>
                <Input id="amount" inputMode="decimal" value={form.amount} onChange={set('amount')} aria-invalid={!valid} />
              </div>
              <div>
                <Label htmlFor="currency">Currency</Label>
                <Select id="currency" value={form.currency} onChange={set('currency')}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select>
              </div>
            </div>
            <div>
              <Label htmlFor="desc">Description (optional)</Label>
              <Input id="desc" maxLength={127} value={form.description} onChange={set('description')} placeholder="e.g. Order #1042" />
            </div>
            {error && <Notice kind="error">{error}</Notice>}
            {!valid && <p className="text-xs text-muted-foreground">Enter an amount greater than 0.</p>}

            <div className={valid ? '' : 'pointer-events-none opacity-50'}>
              <PayPalScriptProvider options={{ clientId, currency: form.currency, intent: 'capture' }} key={form.currency}>
                <PayPalButtons
                  style={{ layout: 'vertical', shape: 'rect' }}
                  disabled={!valid}
                  forceReRender={[form.currency]}
                  createOrder={async () => {
                    setError('');
                    setResult(null);
                    const { amount, currency, description } = latest.current;
                    const { orderId } = await api('/payments/orders', { method: 'POST', body: { amount: Number(amount), currency, description: description || undefined } });
                    return orderId;
                  }}
                  onApprove={async (data) => {
                    try {
                      const { transaction } = await api(`/payments/orders/${data.orderID}/capture`, { method: 'POST' });
                      setResult(transaction);
                    } catch (err) {
                      setError(err.message);
                    }
                  }}
                  onCancel={() => setError('Payment was cancelled before approval.')}
                  onError={() => setError('PayPal reported an error. Please try again.')}
                />
              </PayPalScriptProvider>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Result</CardTitle></CardHeader>
          <CardContent>
            {result ? (
              <div className="space-y-3">
                <Notice kind={result.status === 'COMPLETED' ? 'success' : 'warn'}>
                  Payment {result.status === 'COMPLETED' ? 'captured and verified with PayPal' : `is ${result.status.toLowerCase()}`}.
                </Notice>
                <div className="flex items-center justify-between text-sm"><span className="text-muted-foreground">Amount</span><span className="font-medium">{formatMoney(result.amount, result.currency)}</span></div>
                <div className="flex items-center justify-between text-sm"><span className="text-muted-foreground">Status</span><TxnBadge value={result.status} /></div>
                <div className="flex items-center justify-between gap-3 text-sm"><span className="text-muted-foreground">Capture ID</span><span className="break-all font-mono text-xs">{result.paypal_capture_id}</span></div>
                <Link href={`/transactions/${result.id}`} className="inline-block text-sm font-medium text-primary hover:underline">View transaction →</Link>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Complete the PayPal checkout to see the captured payment here. A verified webhook then confirms the final status.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}

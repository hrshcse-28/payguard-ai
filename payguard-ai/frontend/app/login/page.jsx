'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { LOCAL_MODE, supabase } from '@/lib/supabase';
import { useAuth } from '@/components/auth-provider';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Notice, Spinner } from '@/components/ui/feedback';
import { GoogleButton } from '@/components/google-button';

export default function LoginPage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ email: '', password: '', business: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    if (!loading && user) router.replace('/dashboard');
  }, [loading, user, router]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    try {
      if (mode === 'login') {
        const { error: err } = await supabase.auth.signInWithPassword({ email: form.email, password: form.password });
        if (err) throw err;
        router.replace('/dashboard');
      } else {
        const { data, error: err } = await supabase.auth.signUp({
          email: form.email,
          password: form.password,
          options: { data: { business_name: form.business.trim() || null } },
        });
        if (err) throw err;
        if (data.session) router.replace('/dashboard');
        else setInfo('Account created. Check your email to confirm your address, then log in.');
      }
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-navy p-12 text-white lg:flex">
        <div className="flex items-center gap-2 text-lg font-semibold"><ShieldCheck className="h-6 w-6 text-teal-300" aria-hidden /> PayGuard AI</div>
        <div>
          <h1 className="text-4xl font-semibold leading-tight tracking-tight">Don&apos;t trust the claim.<br />Verify the payment.</h1>
          <p className="mt-4 max-w-md text-white/70">
            Check customer payment screenshots against real PayPal records, get a clear explanation of the risk, and decide what to do next. You stay in control.
          </p>
        </div>
        <p className="text-xs text-white/50">A security and decision-support layer alongside PayPal. Prototype, not a production fraud guarantee.</p>
      </div>

      <div className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-4">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">{mode === 'login' ? 'Welcome back' : 'Create your merchant account'}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{mode === 'login' ? 'Log in to your merchant dashboard.' : 'Start verifying payment claims in minutes.'}</p>
          </div>

          {LOCAL_MODE && (
            <Notice kind="info">
              Local demo mode: data stays on this computer.<br />
              Demo login: <button type="button" className="font-mono underline" onClick={() => setForm((f) => ({ ...f, email: 'demo@payguard.test', password: 'Demo@12345' }))}>demo@payguard.test / Demo@12345</button> (click to fill)
            </Notice>
          )}

          {mode === 'register' && (
            <div>
              <Label htmlFor="business">Business name</Label>
              <Input id="business" value={form.business} onChange={set('business')} maxLength={80} autoComplete="organization" />
            </div>
          )}
          <div>
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" required value={form.email} onChange={set('email')} autoComplete="email" />
          </div>
          <div>
            <Label htmlFor="password">Password</Label>
            <Input id="password" type="password" required minLength={8} value={form.password} onChange={set('password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
            {mode === 'register' && <p className="mt-1 text-xs text-muted-foreground">At least 8 characters.</p>}
          </div>

          {error && <Notice kind="error">{error}</Notice>}
          {info && <Notice kind="success">{info}</Notice>}

          <Button type="submit" className="w-full" disabled={busy}>
            {busy && <Spinner />} {mode === 'login' ? 'Log in' : 'Create account'}
          </Button>
          <div className="flex items-center gap-3 text-xs uppercase tracking-wide text-muted-foreground" aria-hidden>
            <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
          </div>
          <GoogleButton onError={setError} onSuccess={() => router.replace('/dashboard')} />

          <p className="text-center text-sm text-muted-foreground">
            {mode === 'login' ? 'New here?' : 'Already registered?'}{' '}
            <button type="button" className="font-medium text-primary hover:underline" onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); setInfo(''); }}>
              {mode === 'login' ? 'Create an account' : 'Log in'}
            </button>
          </p>
        </form>
      </div>
    </div>
  );
}

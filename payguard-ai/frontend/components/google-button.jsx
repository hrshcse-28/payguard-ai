'use client';
import { useEffect, useRef, useState } from 'react';
import { LOCAL_MODE, supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Notice, Spinner } from '@/components/ui/feedback';

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || '';
const GIS_SRC = 'https://accounts.google.com/gsi/client';

const GoogleLogo = () => (
  <svg viewBox="0 0 48 48" className="h-4 w-4" aria-hidden>
    <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.7c4.3-4 6.9-9.9 6.9-17.1z" />
    <path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-2.9-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z" />
    <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.7c-2.1 1.4-4.9 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
  </svg>
);

/**
 * "Continue with Google".
 * - Local mode: Google Identity Services renders the official button; the backend verifies the ID token.
 * - Supabase mode: standard OAuth redirect through Supabase (Google provider enabled in its dashboard).
 */
export function GoogleButton({ onError, onSuccess }) {
  const holder = useRef(null);
  const [busy, setBusy] = useState(false);
  const [scriptFailed, setScriptFailed] = useState(false);

  useEffect(() => {
    if (!LOCAL_MODE || !CLIENT_ID) return undefined;
    let cancelled = false;

    const init = () => {
      if (cancelled || !window.google?.accounts?.id || !holder.current) return;
      window.google.accounts.id.initialize({
        client_id: CLIENT_ID,
        auto_select: false,
        callback: async ({ credential }) => {
          setBusy(true);
          const { error } = await supabase.auth.signInWithGoogle(credential);
          setBusy(false);
          if (error) onError?.(error.message);
          else onSuccess?.();
        },
      });
      holder.current.innerHTML = '';
      window.google.accounts.id.renderButton(holder.current, { theme: 'outline', size: 'large', text: 'continue_with', shape: 'rectangular', width: 320 });
    };

    if (window.google?.accounts?.id) init();
    else {
      let el = document.querySelector(`script[src="${GIS_SRC}"]`);
      if (!el) {
        el = document.createElement('script');
        el.src = GIS_SRC;
        el.async = true;
        el.defer = true;
        document.head.appendChild(el);
      }
      el.addEventListener('load', init);
      el.addEventListener('error', () => !cancelled && setScriptFailed(true));
    }
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (LOCAL_MODE) {
    if (!CLIENT_ID) {
      return (
        <Notice kind="warn">
          Google sign-in isn&apos;t set up yet. Add <code>NEXT_PUBLIC_GOOGLE_CLIENT_ID</code> (frontend) and <code>GOOGLE_CLIENT_ID</code> (backend). See RUNNING.md, &ldquo;Google sign-in&rdquo;.
        </Notice>
      );
    }
    return (
      <div className="flex flex-col items-center gap-2">
        <div ref={holder} className="flex min-h-[44px] w-full justify-center" aria-label="Continue with Google" />
        {busy && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner /> Signing you in…</p>}
        {scriptFailed && <Notice kind="error">Couldn&apos;t load Google sign-in. Check your internet connection or ad blocker.</Notice>}
      </div>
    );
  }

  return (
    <Button
      type="button"
      variant="outline"
      className="w-full"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${window.location.origin}/dashboard` } });
        if (error) { setBusy(false); onError?.(error.message); }
      }}
    >
      {busy ? <Spinner /> : <GoogleLogo />} Continue with Google
    </Button>
  );
}

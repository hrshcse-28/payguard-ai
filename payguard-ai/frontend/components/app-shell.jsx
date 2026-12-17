'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Bell, FileSearch, LayoutDashboard, LogOut, Menu, ReceiptText, ScrollText, ShieldCheck, ShieldQuestion, Wallet, X } from 'lucide-react';
import { useAuth } from './auth-provider';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { PageLoading } from './ui/feedback';

const NAV = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/transactions', label: 'Transactions', icon: ReceiptText },
  { href: '/payments/new', label: 'New payment', icon: Wallet },
  { href: '/verify', label: 'Verify a claim', icon: ShieldCheck },
  { href: '/investigations', label: 'Investigations', icon: FileSearch },
  { href: '/alerts', label: 'Fraud alerts', icon: Bell },
  { href: '/scam', label: 'Scam analyzer', icon: ShieldQuestion },
  { href: '/audit', label: 'Audit log', icon: ScrollText },
];

export function AppShell({ children }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!loading && !user) router.replace('/login');
  }, [loading, user, router]);
  useEffect(() => setOpen(false), [pathname]);

  if (loading || !user) return <PageLoading label="Checking your session…" />;

  const nav = (
    <nav className="flex flex-col gap-1 p-3" aria-label="Main">
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            className={cn('flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors', active ? 'bg-white/15 text-white' : 'text-white/70 hover:bg-white/10 hover:text-white')}
          >
            <Icon className="h-4 w-4" aria-hidden /> {label}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[240px_1fr]">
      <aside className="hidden flex-col bg-navy text-white lg:flex">
        <div className="flex h-16 items-center gap-2 px-5 text-lg font-semibold"><ShieldCheck className="h-5 w-5 text-teal-300" aria-hidden /> PayGuard AI</div>
        {nav}
        <div className="mt-auto border-t border-white/10 p-4">
          <p className="truncate text-xs text-white/60">{user.email}</p>
          <button
            onClick={async () => { await supabase.auth.signOut(); router.replace('/login'); }}
            className="mt-2 flex items-center gap-2 text-sm text-white/80 hover:text-white"
          >
            <LogOut className="h-4 w-4" aria-hidden /> Log out
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="flex h-14 items-center justify-between border-b bg-card px-4 lg:hidden">
          <span className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-5 w-5 text-primary" aria-hidden /> PayGuard AI</span>
          <button aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen((o) => !o)} className="rounded-md p-2 hover:bg-muted">
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </header>
        {open && (
          <div className="bg-navy text-white lg:hidden">
            {nav}
            <button
              onClick={async () => { await supabase.auth.signOut(); router.replace('/login'); }}
              className="flex w-full items-center gap-2 border-t border-white/10 px-6 py-3 text-sm"
            >
              <LogOut className="h-4 w-4" aria-hidden /> Log out
            </button>
          </div>
        )}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6">{children}</main>
      </div>
    </div>
  );
}

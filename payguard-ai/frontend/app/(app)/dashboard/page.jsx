'use client';
import Link from 'next/link';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, CheckCircle2, Clock, ReceiptText, ShieldAlert, Wallet } from 'lucide-react';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/useLoad';
import { formatDate, formatMoney } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Empty, Notice, PageHeader, PageLoading } from '@/components/ui/feedback';
import { SeverityBadge, TxnBadge } from '@/components/ui/status-badges';

const RISK_COLORS = { Low: '#2f9e6f', Medium: '#d9a21b', High: '#d64545' };

function Stat({ icon: Icon, label, value, sub }) {
  return (
    <Card>
      <CardContent className="flex items-start gap-3 p-5">
        <div className="rounded-md bg-accent p-2 text-accent-foreground"><Icon className="h-5 w-5" aria-hidden /></div>
        <div className="min-w-0">
          <p className="text-sm text-muted-foreground">{label}</p>
          <p className="text-2xl font-semibold tabular-nums">{value}</p>
          {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
        </div>
      </CardContent>
    </Card>
  );
}

export default function DashboardPage() {
  const { data, error, loading } = useLoad(() => api('/dashboard'));
  if (loading) return <PageLoading />;
  if (error) return <Notice kind="error">{error}</Notice>;

  const { stats, riskDistribution, recentAlerts, recentTransactions, activity } = data;
  const hasActivity = activity.some((d) => d.payments || d.claims);
  const chart = [
    { name: 'Low', value: riskDistribution.LOW },
    { name: 'Medium', value: riskDistribution.MEDIUM },
    { name: 'High', value: riskDistribution.HIGH },
  ];
  const hasRisk = chart.some((c) => c.value > 0);
  const value = stats.totalValue.length ? stats.totalValue.map((v) => formatMoney(v.total, v.currency)).join(' · ') : formatMoney(0);

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="Payment activity and security investigations at a glance."
        actions={<Link href="/verify" className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">Verify a claim</Link>}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Stat icon={ReceiptText} label="Total transactions" value={stats.totalTransactions} />
        <Stat icon={CheckCircle2} label="Verified payments" value={stats.verifiedPayments} sub="Completed in PayPal" />
        <Stat icon={ShieldAlert} label="Unverified claims" value={stats.unverifiedClaims} sub="Claims without a verified match" />
        <Stat icon={AlertTriangle} label="High-risk investigations" value={stats.highRisk} />
        <Stat icon={Clock} label="Pending investigations" value={stats.pendingInvestigations} sub="Open, under review or on hold" />
        <Stat icon={Wallet} label="Total transaction value" value={value} sub="Completed payments, per currency" />
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Activity, last 14 days</CardTitle>
          <CardDescription>Verified payments received and claims investigated per day</CardDescription>
        </CardHeader>
        <CardContent>
          {hasActivity ? (
            <div className="h-56" role="img" aria-label="Daily verified payments and investigated claims over the last 14 days">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={activity} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                  <XAxis dataKey="date" tickFormatter={(d) => d.slice(5)} tickLine={false} axisLine={false} fontSize={12} />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={12} />
                  <Tooltip />
                  <Legend />
                  <Line type="monotone" dataKey="payments" name="Verified payments" stroke="#1f7a8c" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="claims" name="Claims investigated" stroke="#d9a21b" strokeWidth={2} dot={false} strokeDasharray="5 3" />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <Empty title="No activity in the last 14 days" />
          )}
        </CardContent>
      </Card>

      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Risk distribution</CardTitle>
            <CardDescription>Rule-based indicators across investigations</CardDescription>
          </CardHeader>
          <CardContent>
            {hasRisk ? (
              <div className="h-56" role="img" aria-label={`Risk distribution: ${chart.map((c) => `${c.value} ${c.name}`).join(', ')}`}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chart} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                    <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={12} />
                    <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={12} />
                    <Tooltip cursor={{ fill: 'hsl(var(--muted))' }} />
                    <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                      {chart.map((c) => <Cell key={c.name} fill={RISK_COLORS[c.name]} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <Empty title="No investigations yet">Verify a payment claim to see risk results here.</Empty>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Fraud alerts</CardTitle>
            <CardDescription>Open alerts that need your attention</CardDescription>
          </CardHeader>
          <CardContent>
            {recentAlerts.length === 0 ? (
              <Empty title="No open alerts" />
            ) : (
              <ul className="divide-y">
                {recentAlerts.map((a) => (
                  <li key={a.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{a.title}</p>
                      <p className="text-xs text-muted-foreground">{a.message}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <SeverityBadge value={a.severity} />
                      {a.investigation_id && <Link href={`/investigations/${a.investigation_id}`} className="text-xs font-medium text-primary hover:underline">View</Link>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader><CardTitle>Recent transactions</CardTitle></CardHeader>
        <CardContent>
          {recentTransactions.length === 0 ? (
            <Empty title="No transactions yet">
              <Link href="/payments/new" className="text-primary hover:underline">Create a PayPal sandbox payment</Link> to get started.
            </Empty>
          ) : (
            <ul className="divide-y">
              {recentTransactions.map((t) => (
                <li key={t.id}>
                  <Link href={`/transactions/${t.id}`} className="flex items-center justify-between gap-3 py-3 hover:bg-muted/40">
                    <div className="min-w-0">
                      <p className="truncate font-mono text-xs text-muted-foreground">{t.paypal_order_id}</p>
                      <p className="text-xs text-muted-foreground">{formatDate(t.created_at)}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-medium tabular-nums">{formatMoney(t.amount, t.currency)}</span>
                      <TxnBadge value={t.status} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}

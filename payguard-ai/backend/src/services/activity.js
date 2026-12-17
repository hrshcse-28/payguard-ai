// Pure helper: bucket rows into per-day counts for the dashboard trend chart (no I/O).
const dayKey = (d) => d.toISOString().slice(0, 10);

export function buildActivity({ payments = [], claims = [], days = 14, now = new Date() }) {
  const buckets = new Map();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    buckets.set(dayKey(d), { date: dayKey(d), payments: 0, claims: 0 });
  }
  const add = (rows, field) => {
    for (const iso of rows) {
      const t = new Date(iso);
      if (Number.isNaN(t.getTime())) continue;
      const b = buckets.get(dayKey(t));
      if (b) b[field] += 1;
    }
  };
  add(payments, 'payments');
  add(claims, 'claims');
  return [...buckets.values()];
}

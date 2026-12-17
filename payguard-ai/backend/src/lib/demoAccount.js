// LOCAL MODE only: ensures a ready-to-use demo merchant exists (idempotent) with a few DEMO payments.
export const DEMO_EMAIL = 'demo@payguard.test';
export const DEMO_PASSWORD = 'Demo@12345';

const rand = (n) => Array.from({ length: n }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');

export async function ensureDemoAccount(db) {
  const out = db.local.register({ email: DEMO_EMAIL, password: DEMO_PASSWORD, businessName: 'Demo Store' });
  if (out.error) return { created: false }; // already exists
  const merchantId = out.session.user.id;
  const samples = [
    { amount: 49.99, currency: 'USD', description: 'Demo: Wireless earbuds', payer_name: 'Demo Buyer One' },
    { amount: 120, currency: 'USD', description: 'Demo: Logo design package', payer_name: 'Demo Buyer Two' },
    { amount: 15.5, currency: 'EUR', description: 'Demo: Digital download', payer_name: 'Demo Buyer Three' },
  ];
  const refs = [];
  for (const s of samples) {
    const row = { merchant_id: merchantId, paypal_order_id: `DEMO1${rand(12)}`, paypal_capture_id: `DEMO1${rand(12)}`, status: 'COMPLETED', captured_at: new Date().toISOString(), raw: { source: 'demo_local' }, ...s };
    await db.from('transactions').insert(row);
    refs.push({ amount: s.amount, currency: s.currency, reference: row.paypal_capture_id });
  }
  return { created: true, refs };
}

// Demo helper: inserts a few COMPLETED transactions for a merchant so Scenarios B and C can be
// demonstrated without waiting on sandbox buyers. These rows are clearly tagged as demo data
// (raw.source = "demo_seed") and are NOT real PayPal payments.
//
// Usage: npm run seed -- merchant@example.com
import { db } from '../src/lib/db.js';

const email = process.argv[2];
if (!email) {
  console.error('Usage: npm run seed -- <merchant-email>');
  process.exit(1);
}

const { data: user, error } = await db.from('users').select('id,email').eq('email', email).maybeSingle();
if (error || !user) {
  console.error(`No merchant found with email ${email}. Register in the app first.`);
  process.exit(1);
}

const rand = (n) => Array.from({ length: n }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
const samples = [
  { amount: 49.99, currency: 'USD', description: 'Demo: Wireless earbuds', payer_name: 'Demo Buyer One' },
  { amount: 120.0, currency: 'USD', description: 'Demo: Logo design package', payer_name: 'Demo Buyer Two' },
  { amount: 15.5, currency: 'EUR', description: 'Demo: Digital download', payer_name: 'Demo Buyer Three' },
];

for (const s of samples) {
  const row = {
    merchant_id: user.id,
    paypal_order_id: `DEMO1${rand(12)}`,
    paypal_capture_id: `DEMO1${rand(12)}`,
    status: 'COMPLETED',
    captured_at: new Date().toISOString(),
    raw: { source: 'demo_seed' },
    ...s,
  };
  const { error: insertError } = await db.from('transactions').insert(row);
  if (insertError) {
    console.error('Insert failed:', insertError.message);
    process.exit(1);
  }
  console.log(`${s.amount.toFixed(2)} ${s.currency}  capture id: ${row.paypal_capture_id}  order id: ${row.paypal_order_id}`);
}
console.log('\nUse a capture id above as the reference when submitting a claim (Scenario C: submit it twice; B: use a made-up reference).');

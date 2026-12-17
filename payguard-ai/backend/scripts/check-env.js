// Pre-flight check: `npm run check`. Verifies env vars, Supabase schema + bucket, and PayPal credentials.
import 'dotenv/config';

const ok = (m) => console.log(`  ✔ ${m}`);
const bad = (m) => { console.log(`  ✘ ${m}`); failed = true; };
const warn = (m) => console.log(`  ! ${m}`);
let failed = false;

if (process.env.LOCAL_MODE === 'true') {
  console.log('LOCAL MODE (no external accounts needed)');
  const { db } = await import('../src/lib/db.js');
  const probe = await db.from('audit_logs').select('id', { count: 'exact', head: true });
  probe.error ? bad(`local database: ${probe.error.message}`) : ok('local database is readable');
  process.env.GEMINI_API_KEY ? ok('GEMINI_API_KEY set (AI explanations on)') : warn('GEMINI_API_KEY not set: investigations use the deterministic report');
  console.log(failed ? '\nSome checks failed.' : '\nAll checks passed. Run: npm run dev');
  process.exit(failed ? 1 : 0);
}

console.log('Environment variables');
for (const k of ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET', 'PAYPAL_WEBHOOK_ID']) {
  process.env[k] ? ok(k) : bad(`${k} is missing`);
}
process.env.GEMINI_API_KEY ? ok('GEMINI_API_KEY (AI explanations on)') : warn('GEMINI_API_KEY not set: investigations use the deterministic report');
if (failed) { console.log('\nFix the variables above in backend/.env, then re-run.'); process.exit(1); }

console.log('\nSupabase');
const { db } = await import('../src/lib/db.js');
for (const t of ['users', 'transactions', 'payment_evidence', 'risk_assessments', 'investigations', 'investigation_actions', 'alerts', 'webhook_events', 'audit_logs']) {
  const { error } = await db.from(t).select('*', { head: true, count: 'exact' }).limit(1);
  error ? bad(`table ${t}: ${error.message} (did you run supabase/schema.sql?)`) : ok(`table ${t}`);
}
const { data: buckets, error: bErr } = await db.storage.listBuckets();
bErr ? bad(`storage: ${bErr.message}`) : buckets.some((b) => b.name === 'payment-evidence') ? ok('storage bucket payment-evidence') : bad('storage bucket payment-evidence is missing (schema.sql creates it)');

console.log('\nPayPal Sandbox');
try {
  const base = process.env.PAYPAL_BASE_URL || 'https://api-m.sandbox.paypal.com';
  const basic = Buffer.from(`${process.env.PAYPAL_CLIENT_ID}:${process.env.PAYPAL_CLIENT_SECRET}`).toString('base64');
  const res = await fetch(`${base}/v1/oauth2/token`, { method: 'POST', headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=client_credentials', signal: AbortSignal.timeout(10000) });
  res.ok ? ok('credentials accepted') : bad(`PayPal rejected the credentials (HTTP ${res.status})`);
  if (!base.includes('sandbox')) warn('PAYPAL_BASE_URL is not the sandbox URL');
} catch (e) { bad(`could not reach PayPal: ${e.message}`); }

console.log(failed ? '\nSome checks failed.' : '\nAll checks passed. Run: npm run dev');
process.exit(failed ? 1 : 0);

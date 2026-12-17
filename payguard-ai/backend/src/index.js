import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import { requireAuth } from './middleware/auth.js';
import { errorHandler } from './lib/http.js';
import { paypalWebhook } from './routes/webhooks.js';
import transactions from './routes/transactions.js';
import payments from './routes/payments.js';
import evidence from './routes/evidence.js';
import investigations from './routes/investigations.js';
import alerts from './routes/alerts.js';
import dashboard from './routes/dashboard.js';
import scam from './routes/scam.js';
import localAuth from './routes/localAuth.js';
import { db } from './lib/db.js';
import { DEMO_EMAIL, DEMO_PASSWORD, ensureDemoAccount } from './lib/demoAccount.js';
import auditRoutes from './routes/audit.js';
import exportsRoutes from './routes/exports.js';

const app = express();
app.set('trust proxy', 1); // Render sits behind a proxy
app.use(helmet());
app.use(cors({ origin: config.frontendUrl, methods: ['GET', 'POST', 'PATCH'], allowedHeaders: ['Authorization', 'Content-Type'] }));

app.get('/health', (_req, res) => res.json({ ok: true }));

// PayPal webhook: raw body (exact bytes for signature verification), no merchant auth.
app.post('/api/webhooks/paypal', express.raw({ type: '*/*', limit: '1mb' }), paypalWebhook);

app.use(express.json({ limit: '100kb' }));

const general = rateLimit({ windowMs: 60_000, limit: 120, standardHeaders: true, legacyHeaders: false });
const heavy = rateLimit({ windowMs: 60_000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many requests, slow down' } });

if (config.localMode) {
  // Local accounts + short-lived signed links to stored screenshots (no Supabase needed).
  app.use('/api/local-auth', heavy, localAuth);
  app.get('/local-files/:token', (req, res) => {
    const hit = db.storage.resolveToken(req.params.token);
    if (!hit) return res.status(404).json({ error: 'Link expired or invalid' });
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'); // the app on :3000 embeds this image
    res.setHeader('Content-Type', hit.mime);
    res.setHeader('Cache-Control', 'private, max-age=60');
    return res.sendFile(hit.file);
  });
  console.log('[mode] LOCAL MODE: no Supabase/PayPal required. Demo data only.');
  const demo = await ensureDemoAccount(db);
  console.log(`[demo] Login: ${DEMO_EMAIL} / ${DEMO_PASSWORD}${demo.created ? '  (account created with 3 demo payments)' : ''}`);
  for (const r of demo.refs || []) console.log(`[demo]   payment ${r.amount.toFixed(2)} ${r.currency}  reference: ${r.reference}`);
}

app.use('/api', general, requireAuth);
app.get('/api/me', (req, res) => res.json({ user: req.user }));
app.use('/api/dashboard', dashboard);
app.use('/api/transactions', transactions);
app.use('/api/payments', payments);
app.use('/api/evidence', heavy, evidence);
app.use('/api/investigations/run', heavy);
app.use('/api/investigations/:id/chat', heavy);
app.use('/api/investigations', investigations);
app.use('/api/alerts', alerts);
app.use('/api/scam', heavy, scam);
app.use('/api/audit', auditRoutes);
app.use('/api/exports', exportsRoutes);

app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
app.use(errorHandler);

app.listen(config.port, () => console.log(`PayGuard AI API listening on :${config.port}`));

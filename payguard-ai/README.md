# PayGuard AI

**Don't trust the claim. Verify the payment.**

AI-powered payment verification and fraud investigation for online merchants, built to PRD v1.1 (Hackathon MVP).
A customer says "I paid" and sends a screenshot. PayGuard extracts the details, checks them against **real PayPal records**, scores the risk with **deterministic rules**, has **Gemini explain** the findings, and leaves every consequential decision to **you**.

```
PayPal payment → Transaction record → Screenshot upload → OCR → Payment Truth Engine
              → Rule-based risk score → AI investigation → Merchant decision
```

## Architecture

| Layer | Tech | Folder |
|---|---|---|
| Frontend | Next.js 14 (App Router), React, Tailwind, shadcn-style components, Recharts | `frontend/` |
| Backend | Node.js + Express (ES modules), Zod validation | `backend/` |
| Database / Auth / Storage | Supabase (PostgreSQL, Auth, private Storage bucket) | `supabase/schema.sql` |
| Payments | PayPal REST API (Sandbox): Orders v2, capture, webhooks | `backend/src/services/paypal.js` |
| AI | Gemini API (explanation + tool-calling chat only) | `backend/src/services/gemini.js` |
| OCR | Tesseract (default) or Google Cloud Vision | `backend/src/services/ocr.js` |

**Who decides what.** The backend is the authority for payment verification, risk scores, recommended actions and permitted actions. Gemini only *explains* those results in plain language. Its output is schema-validated and grounding-checked (any invented ID or amount is rejected), and it falls back to a deterministic report if the AI is unavailable, slow or ungrounded.

> **New here? Follow [RUNNING.md](RUNNING.md). It starts with a no-accounts Local Demo Mode (`LOCAL_MODE=true`) and then covers the full Supabase + PayPal setup.**

Sign-in: email/password and **Continue with Google** (see RUNNING.md, "Google sign-in").

Extras beyond the PRD core: 14-day activity chart, audit-log viewer, CSV export (formula-injection safe), `npm run check` pre-flight, Docker Compose.

## Setup

### 1. Supabase
1. Create a project. In the SQL editor run `supabase/schema.sql` (tables, indexes, RLS, private `payment-evidence` bucket, signup trigger).
2. Copy the project URL, **anon key** (frontend) and **service-role key** (backend only).
3. For quick local testing, you can turn off "Confirm email" under Auth → Providers → Email.

### 2. PayPal Sandbox
1. In the PayPal developer dashboard create a Sandbox **REST app**; copy the client ID and secret. Create a Sandbox *buyer* account for checkout.
2. Webhooks: add a webhook to your app pointing at `https://<your-backend>/api/webhooks/paypal` (use a tunnel such as ngrok locally) subscribing to `PAYMENT.CAPTURE.COMPLETED`, `.PENDING`, `.DENIED`, `.REFUNDED`. Copy its **Webhook ID**.

### 3. Backend
```bash
cd backend
cp .env.example .env        # fill in values
npm install
npm run dev                 # http://localhost:4000  (GET /health)
npm test                    # unit tests for the engines
```
`GEMINI_API_KEY` is optional: without it investigations still run and use a deterministic report.

### 4. Frontend
```bash
cd frontend
cp .env.local.example .env.local   # anon key, API URL, PayPal client ID
npm install
npm run dev                        # http://localhost:3000
```

### Deploy
Frontend → Vercel (set the three `NEXT_PUBLIC_*` vars). Backend → Render web service (`npm start`, root `backend/`, set all vars from `.env.example`, `FRONTEND_URL` = your Vercel URL).

## Demo walkthrough (PRD §16)

Register a merchant, then:

**Scenario A: successful payment.** *New payment* → pay with the sandbox buyer → the backend captures it, the verified webhook confirms it, the dashboard shows a verified payment.

**Scenario B: unverified claim.** *Verify a claim* → upload a made-up payment screenshot (or *Enter details* with a reference that doesn't exist) → **No Matching Record**, risk stays at 0 (a missing record is not proof of fraud), the report explains what's missing, and the recommendation is to hold fulfilment. Approve the drafted customer message if you want it.

**Scenario C: duplicate reference.** Submit a claim with the capture ID of a real payment, then submit a second claim with the same reference (or the same screenshot) → **Duplicate Reference**, high-severity alert, manual-review recommendation, with the earlier claim visible in the checks.

Shortcut without sandbox buyers: `cd backend && npm run seed -- you@example.com` inserts three clearly-tagged **demo** completed transactions (not real PayPal payments) and prints their capture IDs to use as references.

## PRD traceability

| PRD | Implemented in |
|---|---|
| FR-01 Auth | Supabase Auth; `frontend/components/app-shell.jsx` (guard), `backend/src/middleware/auth.js` (every `/api` call verified; all queries scoped to `merchant_id`) |
| FR-02 Dashboard | `routes/dashboard.js`, `app/(app)/dashboard` (stats, risk chart, alerts, recent transactions) |
| FR-03 PayPal | `services/paypal.js`, `routes/payments.js`, `routes/webhooks.js`, `services/webhookProcessor.js` (signature verification via PayPal API, unique event IDs, forward-only status) |
| FR-04 Payment Truth Engine | `services/truthDecision.js` (pure, 7 results, retained checks) + `truthEngine.js` (trusted-record lookup, duplicates) |
| FR-05 Risk detection | `services/riskEngine.js` (PRD point table, cap 100, 0–29/30–59/60+, versioned, inputs stored in `risk_assessments`) |
| FR-06 / §7 Agent | `services/agent.js` (the 8 PRD tools), `report.js` + `reportCore.js` (grounded report) |
| FR-07 Evidence | `routes/evidence.js` (magic-byte validation, private storage, OCR, correction before investigation) |
| FR-08 Assistant | `routes/investigations.js` `POST /:id/chat`, `components/chat-panel.jsx` |
| FR-09 Approvals | proposals → merchant approve/reject (`/:id/actions/...`), action allow-list in `services/actionRules.js` (no refund/cancel/block exists), history + audit logs |
| FR-10 Alerts | `services/alertRules.js`, `routes/alerts.js`, NEW / UNDER_REVIEW / RESOLVED / DISMISSED |
| FR-11 Scam analyzer (P2) | `services/scamAnalyzer.js`; links are parsed as text and never fetched |
| §10 Database | the 8 PRD tables plus an `alerts` table (FR-10 needs persistent status) |

## Security notes
HTTPS in production; service-role and PayPal secrets live only on the backend; Zod validation on every input; rate limiting and Helmet; screenshots stored in a private bucket and shown via 5-minute signed URLs; RLS enabled as defence in depth; AI tools are scoped to the signed-in merchant and can only *propose* actions.

## Known limitations (prototype)
- Risk scores are engineering indicators for human review, **not** fraud probabilities (PRD §5).
- OCR can misread text and **cannot** judge whether an image is authentic; verification relies on PayPal records, never image appearance.
- Approved customer messages are recorded, not sent (no email/WhatsApp integration in MVP).
- Route protection is client-side in the frontend; the backend independently enforces auth and merchant isolation on every request.
- Claim-history rules (repeat claims, frequency) are attributed by the *customer name/handle* you enter; without one they cannot be attributed and are skipped.

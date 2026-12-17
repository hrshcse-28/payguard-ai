# Running PayGuard AI

## FASTEST: run it on your computer with NO accounts (Local Demo Mode)

No Supabase, PayPal or Gemini needed. Data is stored in `backend/data/` on your machine. You only need **Node.js 20+** (nodejs.org, LTS).

Open a terminal in the `payguard-ai` folder, then:

**Windows (Command Prompt / PowerShell)**
```
copy backend\.env.demo backend\.env
copy frontend\.env.demo frontend\.env.local
cd backend
npm install
cd ..\frontend
npm install
```
**Mac / Linux**
```
cp backend/.env.demo backend/.env
cp frontend/.env.demo frontend/.env.local
(cd backend && npm install)
(cd frontend && npm install)
```

Then start two terminals:
```
cd backend  && npm run dev      # API    -> http://localhost:4000
cd frontend && npm run dev      # Web UI -> http://localhost:3000
```
(On Windows Command Prompt use `cd backend` and `npm run dev` on separate lines.)

Open **http://localhost:3000** → **Create an account** (any email/password, 8+ chars). Then:
1. **New payment** → *Create demo payment* (e.g. 49.99 USD). Copy the reference it shows.
2. **Verify a claim → Enter details**: paste that reference with 49.99 / USD → **Verified Match**.
3. Submit the **same reference again** → **Duplicate Reference** + high alert.
4. Submit a made-up reference like `FAKE1234567890ABC` → **No Matching Record**, hold fulfilment.
5. Open an investigation: read the report, approve/reject the proposed actions, ask the assistant a question, check **Alerts**, **Audit log**, **Export CSV**, **Scam analyzer**.

Local mode notes:
- Demo payments are clearly labelled **Demo**; they are not real PayPal payments.
- Screenshot upload works too. The first OCR run downloads Tesseract's English data, so it needs internet once. If OCR can't read an image you can type the details in.
- Add a `GEMINI_API_KEY` to `backend/.env` for AI-written explanations (optional; the app works without it).
- To reset everything, stop the backend and delete the `backend/data` folder.
- Local mode is for demos and development. For real use, follow the Supabase + PayPal guide below.

## Google sign-in ("Continue with Google")

The login page already has the button. It works once you create a free Google OAuth Client ID (about 5 minutes):

1. Go to **console.cloud.google.com** → create a project (any name).
2. **APIs & Services → OAuth consent screen**: choose **External**, enter an app name and your email, save. While the app is in *Testing*, add the Gmail addresses that will sign in under **Test users**.
3. **APIs & Services → Credentials → Create credentials → OAuth client ID → Web application**.
   Under **Authorized JavaScript origins** add exactly `http://localhost:3000` (not 127.0.0.1). No redirect URI is needed for Local Demo Mode.
4. Copy the **Client ID** (ends in `.apps.googleusercontent.com`) and put the **same value** in two places:
   - `backend/.env` → `GOOGLE_CLIENT_ID=...`
   - `frontend/.env.local` → `NEXT_PUBLIC_GOOGLE_CLIENT_ID=...`
5. **Restart both** `npm run dev` terminals (the frontend reads this value only at start).
6. Open http://localhost:3000. The white **Continue with Google** button appears. Click it, pick your account, done.

How it works in Local Demo Mode: Google gives the browser a signed token; the backend verifies the signature, that it was issued for **your** Client ID, that it hasn't expired, and that the email is verified, then creates or opens your account. An email that already has a password account is not auto-linked (you'll be asked to log in with the password).

Using Supabase instead (full setup below)? In Supabase go to **Authentication → Providers → Google**, enable it, paste the Client ID **and Client Secret**. In Google Cloud add the **Authorized redirect URI** `https://<your-project>.supabase.co/auth/v1/callback`. In Supabase **Authentication → URL Configuration** add `http://localhost:3000/dashboard` to Redirect URLs. No `GOOGLE_CLIENT_ID` is needed in the backend in that mode.

| Google problem | Fix |
|---|---|
| `Error 400: origin_mismatch` | The origin in step 3 must match the address bar exactly (`http://localhost:3000`). Wait a minute after saving. |
| "Access blocked: app has not completed verification" | Add your Gmail under OAuth consent screen → **Test users**. |
| "issued for a different app" | `GOOGLE_CLIENT_ID` (backend) and `NEXT_PUBLIC_GOOGLE_CLIENT_ID` (frontend) differ. Make them identical and restart both. |
| Yellow "Google sign-in isn't set up yet" box | The frontend value is missing or you didn't restart the frontend. |
| "Couldn't load Google sign-in" | No internet, or an ad blocker is blocking accounts.google.com. |
| "already has a password account" | You registered this email with a password. Log in with it, or use a different Google account. |

---

# Full setup: Supabase + PayPal Sandbox (production-style)

You need: **Node.js 20+**, a free **Supabase** account, a free **PayPal Developer** account. A Gemini key is optional.

## Step 1. Supabase (database + login)
1. supabase.com → **New project** (note the database password; you won't need it again).
2. Left menu **SQL Editor → New query**, paste all of `supabase/schema.sql`, click **Run**. It should say "Success".
3. **Project Settings → API**: copy **Project URL**, **anon public key**, and **service_role key** (secret: backend only).
4. **Authentication → Providers → Email**: switch **off** "Confirm email" while testing so you can sign in right after registering.

## Step 2. PayPal Sandbox (test money)
1. developer.paypal.com → **Apps & Credentials → Sandbox → Create App**. Copy the **Client ID** and **Secret**.
2. **Testing Tools → Sandbox Accounts**: use the default *Personal* (buyer) account; note its email and password for checkout.
3. Webhook (needed for the "verified webhook" step in Scenario A): your backend must be reachable from the internet.
   Locally run `ngrok http 4000`, then in your app's **Webhooks → Add Webhook** use
   `https://<ngrok-id>.ngrok-free.app/api/webhooks/paypal` and tick `Payment capture completed / pending / denied / refunded`.
   Copy the **Webhook ID**. (Skipping this still lets payments capture; only webhook confirmation is missing.)

## Step 3. Configure
```bash
cd backend && cp .env.example .env            # fill SUPABASE_*, PAYPAL_*, optional GEMINI_API_KEY
cd ../frontend && cp .env.local.example .env.local   # fill anon key, API URL, PayPal client ID
```
Get a free Gemini key at aistudio.google.com/apikey (optional; the app works without it).

## Step 4. Install and check
```bash
cd backend && npm install
npm run check        # verifies env vars, all 9 tables, the storage bucket and PayPal credentials
npm test             # 26 unit tests
cd ../frontend && npm install
```
If `npm run check` shows a ✘, fix that line first. It tells you what's wrong.

## Step 5. Start (two terminals)
```bash
cd backend  && npm run dev     # API on http://localhost:4000  (open /health → {"ok":true})
cd frontend && npm run dev     # app on http://localhost:3000
```
Open http://localhost:3000, **Create an account**, and you're in.

### Or with Docker
```bash
cp .env.example .env && cp backend/.env.example backend/.env   # fill both
docker compose up --build
```

## Step 6. Try the three demo scenarios
- **A: real payment.** *New payment* → pay with the sandbox buyer. Status becomes Completed; the Dashboard counts it.
- **B: fake screenshot.** *Verify a claim* → *Enter details* with amount `49.99`, currency `USD`, reference `FAKE1234567890ABC` → **No Matching Record**, hold fulfilment, report explains what's missing.
- **C: duplicate reference.** Run `cd backend && npm run seed -- you@example.com` (adds 3 tagged demo payments and prints capture IDs). Submit a claim using one capture ID with amount/currency matching → **Verified Match**. Submit the same reference again → **Duplicate Reference**, high alert.
- Then try: the **chat assistant** on an investigation ("Why is this unverified?"), approving a proposed action, **Alerts**, **Audit log**, **Export CSV**, and the **Scam analyzer**.

## Troubleshooting
| Symptom | Fix |
|---|---|
| Backend exits with "Missing required environment variable" | Fill that value in `backend/.env` (run `npm run check`). |
| Browser shows network/CORS error | `FRONTEND_URL` in `backend/.env` must equal the exact frontend origin (`http://localhost:3000`). |
| Login works but pages say "Invalid or expired session" | Frontend and backend point at different Supabase projects; use the same URL in both. |
| PayPal buttons don't appear | `NEXT_PUBLIC_PAYPAL_CLIENT_ID` is empty or not a Sandbox client ID; restart `npm run dev` after editing. |
| "Could not store evidence file" | The `payment-evidence` bucket is missing; re-run `supabase/schema.sql`. |
| OCR reads nothing | Use a clear, high-contrast image, or correct the fields on the review step (the app expects this sometimes). |
| First screenshot is slow | Tesseract downloads its English model on first use; later runs are faster. |
| Docker frontend can't reach API | `NEXT_PUBLIC_*` values are baked in at build time; edit `.env` and rebuild with `--build`. |

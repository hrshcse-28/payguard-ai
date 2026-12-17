// LOCAL MODE only: email/password accounts stored on this computer (replaces Supabase Auth).
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../lib/db.js';
import { asyncHandler, HttpError } from '../lib/http.js';
import { createGoogleVerifier } from '../services/googleAuth.js';

const router = Router();
const creds = z.object({ email: z.string().trim().email().max(200), password: z.string().min(8).max(200) });

router.post('/register', asyncHandler(async (req, res) => {
  const body = creds.extend({ businessName: z.string().trim().max(80).optional() }).parse(req.body);
  const out = db.local.register(body);
  if (out.error) throw new HttpError(409, out.error);
  res.status(201).json({ session: out.session });
}));

router.post('/login', asyncHandler(async (req, res) => {
  const body = creds.pick({ email: true }).extend({ password: z.string().min(1).max(200) }).parse(req.body);
  const out = db.local.login(body);
  if (out.error) throw new HttpError(401, out.error);
  res.json({ session: out.session });
}));

const verifyGoogle = createGoogleVerifier({ clientId: config.google.clientId });

// "Continue with Google": the browser sends Google's signed ID token; we verify it here, never trust the client.
router.post('/google', asyncHandler(async (req, res) => {
  if (!config.google.clientId) throw new HttpError(503, 'Google sign-in is not configured on the server (set GOOGLE_CLIENT_ID).');
  const { credential } = z.object({ credential: z.string().min(20).max(4096) }).parse(req.body);
  const identity = await verifyGoogle(credential);
  const out = db.local.loginWithGoogle(identity);
  if (out.error) throw new HttpError(409, out.error);
  res.json({ session: out.session });
}));

router.post('/logout', asyncHandler(async (req, res) => {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) db.local.logout(header.slice(7).trim());
  res.json({ ok: true });
}));

export default router;

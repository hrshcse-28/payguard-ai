import 'dotenv/config';
import { fileURLToPath } from 'node:url';

// LOCAL_MODE=true runs everything on this computer (file database, local login, no external accounts).
const localMode = process.env.LOCAL_MODE === 'true';

function required(name) {
  const value = process.env[name];
  if (!value) {
    if (localMode) return ''; // not needed in local mode
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

const port = Number(process.env.PORT || 4000);

export const config = {
  localMode,
  dataDir: process.env.LOCAL_DATA_DIR || fileURLToPath(new URL('../data', import.meta.url)),
  publicApiUrl: process.env.PUBLIC_API_URL || `http://localhost:${port}`,
  port,
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
  supabase: {
    url: required('SUPABASE_URL'),
    serviceKey: required('SUPABASE_SERVICE_ROLE_KEY'),
  },
  paypal: {
    clientId: required('PAYPAL_CLIENT_ID'),
    secret: required('PAYPAL_CLIENT_SECRET'),
    webhookId: required('PAYPAL_WEBHOOK_ID'),
    baseUrl: process.env.PAYPAL_BASE_URL || 'https://api-m.sandbox.paypal.com',
  },
  google: { clientId: process.env.GOOGLE_CLIENT_ID || '' },
  gemini: {
    apiKey: process.env.GEMINI_API_KEY || '',
    model: process.env.GEMINI_MODEL || 'gemini-2.0-flash',
    timeoutMs: Number(process.env.AI_TIMEOUT_MS || 8000),
  },
  ocr: {
    provider: process.env.OCR_PROVIDER || 'tesseract',
    visionKey: process.env.GOOGLE_VISION_API_KEY || '',
  },
  evidenceBucket: 'payment-evidence',
  maxEvidenceBytes: 5 * 1024 * 1024,
};

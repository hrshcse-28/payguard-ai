import { config } from '../config.js';

/** Returns { text, confidence, provider }. Throws if the provider fails. */
export async function extractText(buffer) {
  if (config.ocr.provider === 'vision' && config.ocr.visionKey) return visionOcr(buffer);
  return tesseractOcr(buffer);
}

async function tesseractOcr(buffer) {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    const { data } = await worker.recognize(buffer);
    return { text: data.text || '', confidence: Number(data.confidence ?? 0), provider: 'tesseract' };
  } finally {
    await worker.terminate();
  }
}

async function visionOcr(buffer) {
  const res = await fetch(`https://vision.googleapis.com/v1/images:annotate?key=${encodeURIComponent(config.ocr.visionKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      requests: [{ image: { content: buffer.toString('base64') }, features: [{ type: 'TEXT_DETECTION' }] }],
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Vision OCR failed (${res.status})`);
  const annotation = body.responses?.[0]?.fullTextAnnotation;
  return { text: annotation?.text || '', confidence: null, provider: 'google_vision' };
}

/** Detects real image type from magic bytes (never trust the client's mimetype). */
export function sniffImage(buf) {
  if (buf.length > 12) {
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return { mime: 'image/png', ext: 'png' };
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

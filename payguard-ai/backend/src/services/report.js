import { generateJson, geminiEnabled } from './gemini.js';
import {
  REPORT_SCHEMA,
  REPORT_SYSTEM_PROMPT,
  buildPacket,
  fallbackReport,
  findUngrounded,
  sanitizeReport,
} from './reportCore.js';

/**
 * Generates the AI investigation report. Gemini explains; the backend decided the facts.
 * Any failure (no key, timeout, malformed JSON, ungrounded figures) degrades to a deterministic
 * report so an investigation is never blocked by the AI layer.
 * @returns {{ report, source: 'gemini'|'fallback', note?: string, packet }}
 */
export async function generateReport({ evidence, truth, risk, recommendedAction }) {
  const packet = buildPacket({ evidence, truth, risk, recommendedAction });
  const fallback = () => ({ report: fallbackReport({ truth, risk, recommendedAction }), source: 'fallback', packet });

  if (!geminiEnabled()) return { ...fallback(), note: 'AI not configured; deterministic report used.' };

  try {
    const raw = await generateJson({
      system: REPORT_SYSTEM_PROMPT,
      prompt: `EVIDENCE PACKET (trusted, backend-generated):\n${JSON.stringify(packet, null, 2)}\n\nProduce the investigation report as JSON.`,
      schema: REPORT_SCHEMA,
    });
    const report = sanitizeReport(raw);
    const ungrounded = findUngrounded(report, packet);
    if (ungrounded.length) {
      console.warn('[ai] ungrounded tokens, using fallback:', ungrounded);
      return { ...fallback(), note: 'AI output referenced values not in the records; deterministic report used.' };
    }
    return { report, source: 'gemini', packet };
  } catch (err) {
    console.error('[ai] report generation failed:', err.message);
    return { ...fallback(), note: 'AI unavailable; deterministic report used.' };
  }
}

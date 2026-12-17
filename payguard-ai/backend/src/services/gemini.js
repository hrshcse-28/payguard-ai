import { config } from '../config.js';

// Thin Gemini REST client. Gemini is the reasoning/explanation layer only.
export const geminiEnabled = () => Boolean(config.gemini.apiKey);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(body) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.gemini.model)}:generateContent`;
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.gemini.apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(config.gemini.timeoutMs),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return data;
      lastErr = new Error(`Gemini error ${res.status}`);
      if (res.status !== 429 && res.status < 500) throw lastErr; // not retryable
    } catch (err) {
      lastErr = err;
      if (err.name === 'TimeoutError') break; // respect the latency budget
    }
    if (attempt === 0) await sleep(400);
  }
  throw lastErr;
}

const partsText = (data) =>
  (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('').trim();

/** Structured JSON generation. Throws on any failure; callers must have a fallback. */
export async function generateJson({ system, prompt, schema }) {
  const data = await call({
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: schema },
  });
  const text = partsText(data);
  if (!text) throw new Error('Empty Gemini response');
  return JSON.parse(text);
}

/**
 * Tool-calling chat loop. `executeTool(name, args)` runs controlled backend tools.
 * Returns { text, toolCalls }. Capped iterations so the model cannot loop forever.
 */
export async function chatWithTools({ system, history = [], message, tools, executeTool, maxSteps = 4 }) {
  const contents = [
    ...history.map((h) => ({ role: h.role === 'model' ? 'model' : 'user', parts: [{ text: h.text }] })),
    { role: 'user', parts: [{ text: message }] },
  ];
  const toolCalls = [];

  for (let step = 0; step < maxSteps; step++) {
    const data = await call({
      systemInstruction: { parts: [{ text: system }] },
      contents,
      tools: [{ functionDeclarations: tools }],
      generationConfig: { temperature: 0.2 },
    });
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const calls = parts.filter((p) => p.functionCall);
    if (calls.length === 0) return { text: partsText(data), toolCalls };

    contents.push({ role: 'model', parts });
    const responses = [];
    for (const { functionCall } of calls) {
      let result;
      try {
        result = await executeTool(functionCall.name, functionCall.args || {});
      } catch (err) {
        result = { error: err.message };
      }
      toolCalls.push({ name: functionCall.name, args: functionCall.args || {} });
      responses.push({ functionResponse: { name: functionCall.name, response: { result } } });
    }
    contents.push({ role: 'user', parts: responses });
  }
  return { text: 'I reached my tool-use limit for this question. Please ask a narrower question.', toolCalls };
}

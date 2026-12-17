'use client';
import { useEffect, useRef, useState } from 'react';
import { Bot, Send } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Notice, Spinner } from '@/components/ui/feedback';
import { cn } from '@/lib/utils';

const SUGGESTIONS = [
  'Why is this payment unverified?',
  'What information is missing?',
  'Has this payment reference appeared before?',
  'What should I do before fulfilling this order?',
  'Draft a message requesting valid payment confirmation.',
];

export function ChatPanel({ investigationId, initialTurns = [], onProposed }) {
  const [turns, setTurns] = useState(initialTurns); // [{ q, a, source, tools }]
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef(null);

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'nearest' }); }, [turns, busy]);

  async function ask(text) {
    const q = text.trim();
    if (!q || busy) return;
    setBusy(true); setError(''); setQuestion('');
    try {
      const out = await api(`/investigations/${investigationId}/chat`, { method: 'POST', body: { question: q } });
      setTurns((t) => [...t, { q, a: out.answer, source: out.source, tools: out.toolCalls.map((c) => c.name) }]);
      if (out.proposedActions?.length) onProposed?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="max-h-96 space-y-4 overflow-y-auto pr-1" aria-live="polite">
        {turns.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {SUGGESTIONS.map((s) => (
              <button key={s} onClick={() => ask(s)} disabled={busy} className="rounded-full border bg-card px-3 py-1.5 text-left text-xs hover:bg-muted disabled:opacity-50">{s}</button>
            ))}
          </div>
        )}
        {turns.map((t, i) => (
          <div key={i} className="space-y-2">
            <div className="ml-auto w-fit max-w-[85%] rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground">{t.q}</div>
            <div className="flex max-w-[92%] gap-2">
              <Bot className="mt-1 h-4 w-4 shrink-0 text-primary" aria-hidden />
              <div className="min-w-0">
                <p className="whitespace-pre-wrap text-sm">{t.a}</p>
                <p className={cn('mt-1 text-xs text-muted-foreground')}>
                  {t.source === 'fallback' ? 'Recorded summary (AI unavailable)' : 'Gemini, grounded in your records'}
                  {t.tools?.length ? ` · used: ${[...new Set(t.tools)].join(', ')}` : ''}
                </p>
              </div>
            </div>
          </div>
        ))}
        {busy && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner /> Investigating…</div>}
        <div ref={endRef} />
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      <form onSubmit={(e) => { e.preventDefault(); ask(question); }} className="flex gap-2">
        <label htmlFor="chat" className="sr-only">Ask about this payment</label>
        <Input id="chat" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={1000} placeholder="Ask about this payment…" disabled={busy} />
        <Button type="submit" disabled={busy || !question.trim()} aria-label="Send"><Send className="h-4 w-4" /></Button>
      </form>
      <p className="text-xs text-muted-foreground">The assistant can only propose actions. Nothing happens until you approve it.</p>
    </div>
  );
}

// Answers for the right screen: the base data (two attention cards, the destructive escalation, four
// lessons and two plan changes) plus the thread the canvas shows for the first chip.
import { baseAnswers } from '../base.mjs';

const base = baseAnswers();
const asked = (url) => /241/.test(url.searchParams.get('agent') ?? '');
const reply = { v: 2, seq: 3, at: '2026-10-04T15:10:00.000Z', step: 6, kind: 'say',
  text: 'Got it. Switching to renderLane() on my next step.' };

// Studio asks for one provider at a time, so answer with just that provider.
const providers = (url) => {
  const id = url.searchParams.get('provider');
  const all = base['/api/pipeline/providers'].providers;
  return { ok: true, providers: id ? all.filter((p) => p.id === id) : all };
};

export default {
  '/api/pipeline/providers': providers,
  '/api/pipeline/inbox': (url) => ({ ok: true, agentStep: 7,
    messages: asked(url) ? [{ ...base['/api/pipeline/inbox'](url).messages[0], deliveredAt: null,
      deliveredStep: null }] : [] }),
  '/api/pipeline/transcripts/lane': (url) => ({ ok: true,
    events: /241/.test(url.searchParams.get('id') ?? '') ? [reply] : [] })
};

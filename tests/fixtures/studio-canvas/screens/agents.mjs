// Answers for the agents screen: the canvas six agents, with 28 older tasks not recorded.
import { baseAnswers } from '../base.mjs';

const base = baseAnswers();
const canvas = {
  'worker-241': { model: 'sonnet-5-5', effort: 'medium', step: 7,
    doing: 'Writing the Mission Control page from the shared renderers.' },
  'worker-240': { model: 'gpt-5', effort: 'high', doing: 'Running the lane renderer tests.' },
  verifier: { model: '2.5-pro', effort: 'low', step: null, doing: 'Re-checking m29 lane attribution.' },
  architect: { model: 'opus-5-5', effort: 'high', doing: 'Drafting provider settings; needs your design pick.' },
  explorer: { model: 'haiku-5-5', effort: 'low' },
  documenter: { model: 'haiku-5-5', effort: 'low' }
};
const agents = base['/api/pipeline/agents'].agents.map((a) => ({ ...a, ...canvas[a.key] }));

export default {
  '/api/pipeline/agents': { ok: true, agents, notRecorded: 28 }
};

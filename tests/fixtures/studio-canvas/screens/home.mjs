// Answers for the home screen: the canvas agents, where only the first shows a step and the
// verifier and architect name what they work on (m29, plan) instead of a task.
import { baseAnswers } from '../base.mjs';

const base = baseAnswers();
const canvas = {
  'worker-241': { doing: 'Writing the Mission Control page', step: 7 },
  'worker-240': { step: null },
  verifier: { taskId: 'm29', step: null },
  architect: { taskId: 'plan', step: null }
};
const agents = base['/api/pipeline/agents'].agents.map((a) => ({ ...a, ...canvas[a.key] }));

export default {
  '/api/pipeline/agents': { ok: true, agents, notRecorded: 0 }
};

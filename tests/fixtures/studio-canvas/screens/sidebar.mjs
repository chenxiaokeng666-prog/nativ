// Answers for the sidebar screen: three live agents and six open review rows, as the canvas draws.
import { baseAnswers } from '../base.mjs';

const base = baseAnswers();
const agents = base['/api/pipeline/agents'].agents
  .map((a) => (a.role === 'architect' ? { ...a, state: 'idle' } : a));
const changes = base['/api/pipeline/plan-changes'].changes.slice(0, 1);

export default {
  '/api/pipeline/agents': { ...base['/api/pipeline/agents'], agents },
  '/api/pipeline/plan-changes': { ...base['/api/pipeline/plan-changes'], changes }
};

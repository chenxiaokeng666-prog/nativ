// Answers for the models screen: one provider per request, as the canvas sample shows them.
import { baseAnswers } from '../base.mjs';

const base = baseAnswers();
const all = base['/api/pipeline/providers'].providers;
const baseAgents = base['/api/pipeline/agents'].agents;
// The canvas has a project manager row with a spend amount; the base sample has no such agent.
const pm = { key: 'pm', role: 'pm', taskId: null, runId: null, provider: 'claude-cli',
  model: 'claude-sonnet-5-5', effort: 'medium', state: 'idle', step: null, doing: 'Idle',
  stats: { tasks: 10, firstTryRate: null, costUsd: 4.5, runs: 10 } };

export default {
  '/api/pipeline/providers': (url) => {
    const id = url.searchParams.get('provider');
    return { ok: true, providers: id ? all.filter((p) => p.id === id) : all };
  },
  '/api/pipeline/agents': { ok: true, agents: [...baseAgents, pm], notRecorded: 0 }
};

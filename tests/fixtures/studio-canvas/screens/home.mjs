// Answers for the home screen: the canvas agents (only the first shows a step; the verifier and
// architect name m29 and plan) and three activity events for the feed.
import { baseAnswers, NOW } from '../base.mjs';

const base = baseAnswers();
const canvas = {
  'worker-241': { doing: 'Writing the Mission Control page', step: 7 },
  'worker-240': { step: null },
  verifier: { taskId: 'm29', step: null },
  architect: { taskId: 'plan', step: null }
};
const agents = base['/api/pipeline/agents'].agents.map((a) => ({ ...a, ...canvas[a.key] }));

const at = (hhmm) => `${new Date(NOW).toISOString().slice(0, 10)}T${hhmm}:00.000Z`;
const lane = { kind: 'agent', id: 'worker-241' };
const event = (kind, time, data, task) => ({ v: 1, at: at(time), src: 'runner', lane, kind, data,
  ...(task ? { task: { id: task, via: 'worktree' } } : {}) });
const events = [
  event('verify', '15:41', { pass: true, durationMs: 4000 }, 'task-239'),
  event('verify', '15:36', { pass: false, durationMs: 4000 }, 'task-240'),
  event('decision', '15:10', { action: 'decide', kind: 'escalation', ref: 'esc-12', verdict: 'approve',
    deciderKind: 'human' })
];

export default {
  '/api/pipeline/agents': { ok: true, agents, notRecorded: 0 },
  '/api/pipeline/activity': { ok: true, cursor: null, windowMinutes: 60, lanes: [], events, truncated: false }
};

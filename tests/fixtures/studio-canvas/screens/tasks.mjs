// Answers for the tasks screen: the canvas plan (m30 with seven tasks, m31 beside it).
import { baseAnswers, NOW } from '../base.mjs';

const base = baseAnswers();
const task = (id, title, status, role, deps = []) => ({
  id, title, status, assignedSubagent: role, dependencies: deps, targetFiles: [`src/${id}.ts`],
  verificationCommand: 'npm test', notes: '', complexity: 'standard', acceptanceCriteria: [],
  isAvailable: status === 'pending' && deps.length === 0, circuitBreaker: { consecutiveFailures: 0 }
});
const m30 = [
  task('task-238', 'Usage share of the limit window', 'completed', 'worker'),
  task('task-239', 'Owner pause and keyed runner controls', 'completed', 'worker'),
  task('task-240', 'Shared panel renderers for lanes, digest and needs-you rows', 'in_progress', 'worker'),
  task('task-241', 'Mission Control page', 'in_progress', 'worker'),
  task('task-242', 'Document Mission Control', 'pending', 'documenter', ['task-241']),
  task('task-243', 'Register suites and run the full regression', 'pending', 'worker', ['task-242']),
  task('task-304', 'Attribution test covers a subagent violation', 'pending', 'worker')
];
const milestones = [
  { id: 'm30', name: 'Mission Control', status: 'in_progress', tasks: m30 },
  { id: 'm31', name: 'Prove it', status: 'pending', tasks: [task('task-310', 'Measure it', 'pending', 'worker')] }
];

// A finished run, or an aborted one for a task that has not started again.
const done = (id, model, status = 'completed') => ({
  runId: `run-${id.slice(-3)}`, taskId: id, status, engine: 'cli', model, thinking: null,
  usage: null, pid: null, branch: `agent/${id}`, worktreeDir: `/work/${id}`, command: 'agent',
  startedAt: new Date(NOW - 90 * 60_000).toISOString(), endedAt: new Date(NOW - 60 * 60_000).toISOString(),
  durationMs: 1_800_000, exitCode: 0, signal: null, timeoutSeconds: 1800
});
const runs = [...base['/api/pipeline/tasks/runs'].runs, done('task-238', 'claude-haiku'),
  done('task-239', 'claude-sonnet'), done('task-243', 'claude-sonnet', 'aborted'),
  done('task-304', 'claude-haiku', 'aborted')];
const agents = base['/api/pipeline/agents'].agents
  .map((a) => (a.key === 'documenter' ? { ...a, model: 'claude-haiku' } : a));

export default {
  '/api/pipeline/tasks': { ok: true, projectName: null, overallStatus: 'in_progress',
    activeMilestoneId: 'm30', milestones },
  '/api/pipeline/tasks/runs': { ok: true, runs },
  '/api/pipeline/agents': { ok: true, agents, notRecorded: 0 }
};

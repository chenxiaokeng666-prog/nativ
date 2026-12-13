// Untidy project for the real-data run, written in nativ's own record formats: a master plan
// and activity events appended by nativ's own event log. Times are relative to now, so lanes stay live.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { baseAnswers } from '../studio-canvas/base.mjs';

export const MESSY_MODEL = 'run-9f3c2a71b0';
const SESSION = 's:3f2a9c1e-7b4d-4e8a-9c21-5d6e7f8a9b0c';
const MODEL = 'claude-sonnet-4-5';
const MIN = 60000;

// Old shape kept for the unit tests: canvas answers with run ids where model names belong.
export function messyAnswers() {
  const answers = baseAnswers();
  const providers = answers['/api/pipeline/providers'];
  const agents = answers['/api/pipeline/agents'];
  if (Array.isArray(agents.agents)) agents.agents.forEach((a) => { a.model = MESSY_MODEL; });
  if (Array.isArray(providers.providers)) providers.providers.forEach((p) => { p.model = MESSY_MODEL; });
  return answers;
}

const task = (id, title, status) => ({ id, title, status, targetFiles: [`src/${id}.ts`] });

// A finished milestone that still holds a dropped task, and an active one.
export function messyPlan() {
  return {
    projectName: 'untidy', overallStatus: 'in_progress', activeMilestoneId: 'm2',
    milestones: [
      { id: 'm1', name: 'Foundations', status: 'completed', tasks: [
        task('task-1', 'Set up the log', 'completed'), task('task-2', 'Read the log', 'completed'),
        task('task-3', 'Fold lanes', 'completed'), task('task-5', 'Old idea', 'dropped')] },
      { id: 'm2', name: 'Autonomous office', status: 'in_progress', tasks: [
        task('task-4', 'Show agents', 'in_progress'), task('task-6', 'Show spend', 'pending'),
        task('task-7', 'Show review', 'pending')] }
    ]
  };
}

function maker(now) {
  const at = (minAgo) => new Date(now - minAgo * MIN).toISOString();
  const base = (src, lane, minAgo, ref) => ({ v: 1, at: at(minAgo), src, lane, ...(ref ? { task: ref } : {}) });
  return { at, base };
}

function runnerEvents(m, n, taskId, passes) {
  const runId = `run-${String(n).padStart(2, '0')}c4e8a1b7d`;
  const lane = { id: `run:${runId}`, role: 'worker', model: MODEL, provider: 'claude-cli', runId };
  const ref = { id: taskId, via: 'env' };
  const t = 200 - n * 10;
  const out = [
    { ...m.base('runner', lane, t, ref), kind: 'run', data: { runId, status: 'running', engine: 'claude-cli' } },
    { ...m.base('runner', lane, t - 2, ref), kind: 'usage', data: { runId, model: MODEL, turns: 6,
      input: 41000, output: 9000, cacheRead: 120000, cacheCreation: 8000, costUsd: 0.4231 } }
  ];
  passes.forEach((pass, i) => out.push({ ...m.base('runner', lane, t - 3 - i, ref), kind: 'verify',
    data: { pass, durationMs: 4200 } }));
  out.push({ ...m.base('runner', lane, t - 6, ref), kind: 'run',
    data: { runId, status: 'completed', engine: 'claude-cli' } });
  return out;
}

// Chat agents have long ids and tool steps with no provider; the main session has no model.
function chatEvents(m) {
  const worker = { id: `${SESSION}/a:7d1e4f2a9b3c5e60`, role: 'worker', agentType: 'worker', model: MODEL };
  const checker = { id: `${SESSION}/a:0b9d3c5e7f1a2c48`, role: 'verifier', agentType: 'verifier' };
  const main = { id: SESSION };
  const own = { id: 'task-4', via: 'worktree' };
  const ran = { id: 'task-4', via: 'command' };
  const tool = (lane, min, data, ref) => ({ ...m.base('hook', lane, min, ref), kind: 'tool', data });
  return [
    { ...m.base('hook', main, 30), kind: 'agent', data: { phase: 'start' } },
    tool(main, 20, { name: 'Bash', program: 'nativ', nativ: 'task start', taskId: 'task-4', ok: true }, ran),
    { ...m.base('hook', main, 19, ran), kind: 'task', data: { action: 'start', by: 'main' } },
    tool(main, 12, { name: 'Bash', program: 'git', ok: true }, own),
    tool(main, 4, { name: 'Bash', program: 'npm', ok: true }, own),
    { ...m.base('hook', worker, 18), kind: 'agent', data: { phase: 'start' } },
    tool(worker, 10, { name: 'Edit', path: 'src/task-4.ts', added: 40, removed: 3, ok: true }, own),
    tool(worker, 2, { name: 'Edit', path: 'src/task-4.ts', added: 6, removed: 0, ok: true }, own),
    { ...m.base('hook', checker, 8), kind: 'agent', data: { phase: 'start' } },
    tool(checker, 1, { name: 'Read', path: 'src/task-4.ts', ok: true }, own)
  ];
}

function sideEvents(m) {
  const doc = { id: 'run:run-doc00c4e8a1b7d', role: 'documenter', model: MODEL, provider: 'claude-cli' };
  const human = { id: 'cli:owner' };
  return [
    { ...m.base('runner', doc, 90), kind: 'usage', data: { runId: 'run-doc00c4e8a1b7d', model: MODEL,
      turns: 3, input: 9000, output: 2000, cacheRead: 0, cacheCreation: 0, costUsd: 0.1 } },
    { ...m.base('cli', human, 50), kind: 'decision', data: { action: 'decide', kind: 'plan_change',
      ref: 'pc-1', verdict: 'approved', deciderKind: 'human' } }
  ];
}

// First-try 2/3: task-1 and task-2 pass at once, task-3 fails once.
export function messyEvents(now = Date.now()) {
  const m = maker(now);
  return [
    ...runnerEvents(m, 1, 'task-1', [true]), ...runnerEvents(m, 2, 'task-2', [true]),
    ...runnerEvents(m, 3, 'task-3', [false, true]), ...runnerEvents(m, 4, 'task-3', [true]),
    ...runnerEvents(m, 5, 'task-2', [true]), ...chatEvents(m), ...sideEvents(m)
  ];
}

// Agents that worked on a task (not just ran its commands), counted from the events.
export function workersOf(events) {
  const lanes = new Map();
  for (const e of events) {
    if (!e.task || e.task.via === 'command' || e.lane.id === SESSION) continue;
    if (!lanes.has(e.task.id)) lanes.set(e.task.id, new Set());
    lanes.get(e.task.id).add(e.lane.id);
  }
  return Object.fromEntries([...lanes].map(([id, set]) => [id, set.size]));
}

// Writes the project into a new temp folder with nativ's own event log writer from dist.
export async function buildMessyProject(distDir) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-messy-'));
  fs.mkdirSync(path.join(dir, '.ai'));
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(messyPlan(), null, 2));
  const log = await import(pathToFileURL(path.join(distDir, 'core', 'activity', 'event-log.js')).href);
  const events = messyEvents();
  for (const e of events) {
    if (!log.appendEvent(dir, e)) throw new Error(`The event log refused a ${e.kind} event.`);
  }
  const remove = () => fs.rmSync(dir, { recursive: true, force: true });
  return { dir, events, workers: workersOf(events), remove };
}

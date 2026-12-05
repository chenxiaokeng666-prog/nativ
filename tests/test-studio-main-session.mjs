// The main chat session is the project manager and gets no credit for work it handed out.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { foldLanes } from '../dist/core/activity/lanes.js';
import { doerLane } from '../dist/core/scorecard/attribution.js';
import { Groups } from '../dist/core/scorecard/groups.js';
import { handleAgents } from '../dist/server/routes/agents-routes.js';

console.log('--- Main session is the project manager ---');

const NOW = Date.now();
let n = 0;
const at = () => new Date(NOW - 60000 + n++ * 100).toISOString();
const ev = (lane, kind, data, task) => ({
  v: 1, at: at(), src: 'hook', lane, kind, data, ...(task ? { task } : {}),
});
const mainA = { id: 's:a', session: 'a', role: 'main' };
const mainB = { id: 's:b', session: 'b', role: 'main' };
const worker = { id: 's:a/a:w', session: 'a', agent: 'w', agentType: 'worker', role: 'worker' };
const hold = (via) => ({ id: 'task-1', via });
const tool = (lane, data, via) => ev(lane, 'tool', { name: 'Bash', ok: true, ...data }, via && hold(via));
const edit = (lane, via) => tool(lane, { name: 'Edit', path: 'src/a.ts', added: 1, removed: 0 }, via);
const scoreTask = { id: 'task-1', targetFiles: ['src/a.ts'] };
const before = '2999-01-01T00:00:00.000Z';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-main-session-'));
fs.mkdirSync(path.join(root, '.ai'));
fs.mkdirSync(path.join(root, '.nativ'));
const plan = {
  projectName: 'demo', overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'now', status: 'in_progress', tasks: [{
    id: 'task-1', title: 'Task one', description: '', assignedSubagent: 'backend', dependencies: [],
    targetFiles: ['src/a.ts'], status: 'in_progress', verificationCommand: 'true',
  }] }],
};
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify(plan));

const lanesOf = (events) => foldLanes(events, plan, NOW, { windowMinutes: 60 });
const cards = (events) => handleAgents(root, { snapshot: () => ({ lanes: lanesOf(events) }) }).agents;
const handedOut = (workerFirst) => {
  const run = [
    tool(mainA, { nativ: 'task start' }, 'command'),
    tool(mainA, { program: 'ls' }, 'worktree'),
    tool(mainA, { nativ: 'task complete' }, 'command'),
  ];
  const work = [edit(worker, 'worktree'), ev(worker, 'agent', { phase: 'stop' })];
  return workerFirst ? [...work, ...run] : [...run, ...work];
};

// A live main session with nothing recorded and no task.
{
  const out = cards([tool(mainA, { program: 'ls' })]);
  const pm = out.filter((a) => a.role === 'pm');
  assert.equal(pm.length, 1);
  assert.equal(pm[0].key, 's:a');
  assert.equal(pm[0].taskId, null);
  assert.equal(pm[0].state, 'working');
  assert.equal(pm[0].provider, null);
  assert.equal(pm[0].model, null);
  assert.equal(pm[0].effort, null);
  assert.ok(!JSON.stringify(out.filter((a) => a.key === 's:a')).includes('unknown'));
  console.log('  ok live main session is one pm card without task or provider');
}

// The idle pm card shows only when no main session is live.
{
  assert.equal(cards([]).filter((a) => a.role === 'pm' && a.key === 'pm').length, 1);
  assert.equal(cards([tool(mainA, { program: 'ls' })]).filter((a) => a.key === 'pm').length, 0);
  console.log('  ok idle pm card only without a live main session');
}

// Two open sessions are two cards.
{
  const out = cards([tool(mainA, { program: 'ls' }), tool(mainB, { program: 'ls' })]);
  assert.deepEqual(out.filter((a) => a.role === 'pm').map((a) => a.key).sort(), ['s:a', 's:b']);
  console.log('  ok two main sessions give two cards');
}

// Recorded provider and model are used as they are.
{
  const rec = { ...mainA, provider: 'claude', model: 'model-x', effort: 'high' };
  const pm = cards([tool(rec, { program: 'ls' })]).find((a) => a.key === 's:a');
  assert.deepEqual([pm.provider, pm.model, pm.effort], ['claude', 'model-x', 'high']);
  console.log('  ok recorded provider, model and effort show');
}

// A session started with another role keeps it.
{
  const arch = { ...mainA, role: 'architect' };
  const card = cards([tool(arch, { program: 'ls' })]).find((a) => a.key === 's:a');
  assert.equal(card.role, 'architect');
  console.log('  ok NATIV_ROLE session keeps its role');
}

// Handing out a task gives the session no task and no credit, in either event order.
for (const workerFirst of [false, true]) {
  const events = handedOut(workerFirst);
  const lanes = lanesOf(events);
  assert.equal(lanes.find((l) => l.id === 's:a').task, null);
  assert.equal(lanes.find((l) => l.id === worker.id).task.id, 'task-1');
  assert.equal(cards(events).find((a) => a.key === 's:a').taskId, null);
  assert.equal(doerLane(events, scoreTask, before), worker.id);
}
console.log('  ok handed-out task: worker has it and the credit, session has neither');

// The same with a worker that held the task but wrote no target file.
{
  const events = [
    tool(mainA, { nativ: 'task start' }, 'command'),
    tool(worker, { program: 'ls' }, 'worktree'),
    tool(mainA, { nativ: 'task complete' }, 'command'),
  ];
  assert.equal(doerLane(events, { ...scoreTask, targetFiles: ['none.ts'] }, before), worker.id);
  console.log('  ok a later main command does not take a worker hold');
}

// Credit when the session did the work itself.
{
  const events = [tool(mainA, { nativ: 'task start' }, 'command'), edit(mainA)];
  assert.equal(doerLane(events, scoreTask, before), 's:a');
  assert.equal(lanesOf(events).find((l) => l.id === 's:a').task.id, 'task-1');
  const held = [tool(mainA, { nativ: 'task start' }, 'command')];
  assert.equal(doerLane(held, scoreTask, before), 's:a');
  console.log('  ok session that edited or alone held the task is credited');
}

// "main" and "pm" form one group; the recorded role stays as it is.
{
  const groups = new Groups('role');
  assert.equal(groups.get('main', null), groups.get('pm', null));
  assert.deepEqual(groups.get('main', null).key, { role: 'pm' });
  assert.deepEqual(new Groups('model').get('main', 'm').key, { model: 'm' });
  console.log('  ok main and pm share one scorecard group');
}

fs.rmSync(root, { recursive: true, force: true });
console.log('Main session tests passed.');

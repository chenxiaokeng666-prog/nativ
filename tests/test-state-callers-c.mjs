import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeExternalProject, git } from './helpers/external-project.mjs';

for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY',
  'NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY']) delete process.env[k];
process.env.NATIV_PROVIDER_CHILD = '1';
const p = makeExternalProject();
process.env.NATIV_HOME = p.home;
delete process.env.NATIV_ROLE;
const { runLearnPropose, runLearnList } = await import('../src/commands/learn.ts');
const { runFindingList } = await import('../src/commands/finding.ts');
const { runPlanList } = await import('../src/commands/plan.ts');
const { runEscalationResolve } = await import('../src/commands/escalation.ts');
const { runFindingAdd } = await import('../src/commands/finding.ts');
const { runPlanPropose } = await import('../src/commands/plan.ts');
const { resolveState, statePath, LEGACY_DIRS } = await import('../src/modules/state/index.ts');

const sub = path.join(p.repo, 'sub');
fs.mkdirSync(sub);
const wt = path.join(p.home, 'worktrees', p.id, 'task-1');
fs.mkdirSync(path.dirname(wt), { recursive: true });
git(p.repo, 'worktree', 'add', '-q', wt, '-b', 'a');

// Capture console output of a command as JSON.
async function json(fn) {
  const lines = [];
  const orig = console.log;
  console.log = (s) => lines.push(String(s));
  try {
    await fn();
  } finally {
    console.log = orig;
  }
  return JSON.parse(lines.join('\n'));
}

const dirs = [p.repo, sub, wt];
for (const [i, dir] of dirs.entries()) {
  const added = await json(() => runLearnPropose(`lesson ${i}`, dir, { json: true }));
  assert.equal(added.insight, `lesson ${i}`);
}
for (const dir of dirs) {
  const items = await json(() => runLearnList(dir, { json: true }));
  assert.equal(items.length, 3);
  assert.deepEqual(await json(() => runPlanList(dir, { json: true })), []);
  assert.deepEqual(await json(() => runFindingList(dir, { json: true })), []);
}

// State is external; nothing was created in the repo or the worktree.
assert.ok(fs.existsSync(statePath(resolveState(p.repo), 'learnings')));
for (const dir of [p.repo, wt]) {
  for (const name of ['.ai', '.nativ']) assert.ok(!fs.existsSync(path.join(dir, name)), name);
}

// Escalation resolve, finding add and plan propose write to the external state only.
const planFile = statePath(resolveState(p.repo), 'plan');
const escFile = statePath(resolveState(p.repo), 'escalations');
const changesFile = statePath(resolveState(p.repo), 'planChanges');
const task = { id: 't1', title: 't1', description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: ['a.ts'], status: 'pending', verificationCommand: 'true' };
fs.mkdirSync(path.dirname(planFile), { recursive: true });
fs.writeFileSync(planFile, JSON.stringify({ version: '1.0.0', projectName: 'd', lastUpdated: 'x',
  overallStatus: 'in_progress', activeMilestoneId: 'm1',
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [task] }] }));
fs.writeFileSync(escFile, JSON.stringify({ version: '1', projectName: 'd', escalations: [
  { id: 'esc-1', taskId: 't1', type: 'schema_flaw', summary: 's', status: 'pending_review' }] }));
const treeBefore = fs.readdirSync(p.repo).sort();
const eventsDir = statePath(resolveState(p.repo), 'eventsDir');
process.env.NATIV_AGENT_ID = 'tester';

await json(() => runEscalationResolve('esc-1', p.repo, { notes: 'done', json: true }));
const esc = JSON.parse(fs.readFileSync(escFile, 'utf8')).escalations[0];
assert.notEqual(esc.status, 'pending_review');
assert.equal(esc.resolutionNotes, 'done');

const logs = [];
const origLog = console.log;
console.log = (s) => logs.push(String(s));
runFindingAdd('t1', p.repo, { kind: 'defect', severity: 'low' });
console.log = origLog;
assert.match(logs.join(''), /^f-[0-9a-f]{6}$/);
assert.ok(fs.readdirSync(eventsDir).length > 0, 'finding event written to external events');

assert.equal(fs.existsSync(changesFile), false);
await json(() => runPlanPropose('t1', p.repo, { reason: 'why', notes: 'a note', json: true }));
const changes = JSON.parse(fs.readFileSync(changesFile, 'utf8'));
assert.ok(JSON.stringify(changes).includes('"t1"'), 'plan change recorded externally');

assert.deepEqual(fs.readdirSync(p.repo).sort(), treeBefore);
for (const name of Object.values(LEGACY_DIRS)) assert.ok(!fs.existsSync(path.join(p.repo, name)), name);
fs.rmSync(p.tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
console.log('state callers c ok');

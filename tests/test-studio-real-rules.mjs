import assert from 'node:assert/strict';
import { textIssues, disagreements } from '../scripts/studio-visual/text-rules.mjs';
import { messyAnswers, MESSY_MODEL } from './fixtures/studio-real/project.mjs';

// Run with `npx tsx tests/test-studio-real-rules.mjs`.
console.log('--- Real-data text rules ---');
assert.equal(textIssues('home', 'Model: Haiku 5.5, 42%, 5 Oct').length, 0);
assert.equal(textIssues('home', 'Model: run-9f3c2a71b0').length, 1);
assert.equal(textIssues('home', 'Hit rate 0.4231').length, 1);
assert.equal(textIssues('home', 'Done 2026-10-04T15:45:00.000Z').length, 1);
assert.equal(textIssues('home', 'Cost undefined').length, 1);
assert.equal(disagreements([{ screen: 'a', label: 'Tasks', value: '4' },
  { screen: 'b', label: 'Tasks', value: '5' }]).length, 1);
assert.equal(disagreements([{ screen: 'a', label: 'Tasks', value: '4' },
  { screen: 'b', label: 'Tasks', value: '4' }]).length, 0);
assert.ok(messyAnswers()['/api/pipeline/agents'] && MESSY_MODEL.startsWith('run-'));
console.log('✔ text rules');

// Every rule: one failing text and one near miss that must pass.
import fs from 'node:fs';
import path from 'node:path';
import {
  agentIssues, tileIssues, missingFacts, probeIssues
} from '../scripts/studio-visual/text-rules.mjs';
import { buildMessyProject } from './fixtures/studio-real/project.mjs';

const one = (text) => textIssues('t', text).length;
const cases = [
  ['a lane id', 'Lane s:3f2a9c1e-7b4d', 'Status: ready, tasks: 4'],
  ['a lane id', 'Agent x/a:7d1e4f2a9b', 'Dispatch a task'],
  ['a session id', 'Session 9f3c2a71', 'Session started 14:05'],
  ['a run id', 'Run run-9f3c2a71 failed', 'Run 12 failed'],
  ['a UUID', 'Id 3f2a9c1e-7b4d-4e8a-9c21-5d6e7f8a9b0c', 'Id 3f2a9c1e-7b4d'],
  ['long hex', 'Hash 9f3c2a71b0d45e6f', 'Commit 9f3c2a7, task-241, v1.0.0'],
  ['decimals', 'Rate 0.66667', 'Rate 67%, 0.5, 5.5'],
  ['iso day', 'Day 2026-12-03', 'Day Thursday, 3 Dec'],
  ['iso time', 'At 2026-12-03T10:15:00Z', 'At 10:15'],
  ['undefined', 'Cost undefined', 'Nullable and undefinedness are words'],
  ['null', 'Cost null', 'Nullable cost'],
  ['NaN', 'Cost NaN', 'Banana'],
  ['object', 'Cost [object Object]', 'Object store'],
  ['raw role', 'Role Pm', 'Role Project manager, Pms'],
  ['raw provider', 'Via claude-cli', 'Via Claude CLI']
];
for (const [name, bad, good] of cases) {
  assert.equal(one(bad), 1, `${name} must fail: ${bad}`);
  assert.equal(one(good), 0, `${name} near miss must pass: ${good}`);
}
assert.equal(one('Fix 7-char commit 9f3c2a7 and task-611 at v2.1.3'), 0);

const card = (name, text, task = '') => ({ name, text, task });
assert.equal(agentIssues('a', [card('Worker', 'model not set')]).length, 1);
assert.equal(agentIssues('a', [card('Worker', 'unknown model')]).length, 1);
assert.equal(agentIssues('a', [card('Worker', 'model not recorded')]).length, 0);
assert.equal(agentIssues('a', [card('Main', 'idle')]).length, 1);
assert.equal(agentIssues('a', [card('Project manager', 'idle')]).length, 0);
const twin = [card('A', '', 'task-4'), card('B', '', 'task-4')];
assert.equal(agentIssues('a', twin).length, 1);
assert.equal(agentIssues('a', twin, { 'task-4': 2 }).length, 0);

assert.equal(tileIssues('h', [{ title: 'Spend', text: 'Spend\n$4' }]).length, 1);
assert.equal(tileIssues('h', [{ title: 'Spend', text: 'Spend today\n$4' }]).length, 0);

assert.equal(missingFacts('home', []).length > 0, true);
const home = ['milestone', 'first-try', 'live-agents', 'review-count', 'needs-you']
  .map((label) => ({ label, value: '1' }));
assert.equal(missingFacts('home', home).length, 0);
const clean = { errors: [], foreign: [], writes: [], loading: '' };
assert.equal(probeIssues('h', clean).length, 0);
assert.equal(probeIssues('h', { ...clean, errors: ['boom'] }).length, 1);
assert.equal(probeIssues('h', { ...clean, foreign: ['http://x.test/a'] }).length, 1);
assert.equal(probeIssues('h', { ...clean, loading: 'skeleton' }).length, 1);

// The untidy project is written in nativ's own formats, with a main session that started a worker's task.
const project = await buildMessyProject(path.resolve('dist'));
try {
  const plan = JSON.parse(fs.readFileSync(path.join(project.dir, '.ai', 'master_plan.json'), 'utf8'));
  assert.equal(plan.milestones[0].status, 'completed');
  assert.ok(plan.milestones[0].tasks.some((t) => t.status === 'dropped'));
  assert.equal(project.workers['task-4'], 2);
  const main = project.events.filter((e) => e.lane.id.startsWith('s:') && !e.lane.id.includes('/'));
  assert.ok(main.length > 0 && main.every((e) => !e.lane.model));
  assert.ok(main.some((e) => e.task?.via === 'command' && e.kind === 'task'));
  assert.ok(fs.readdirSync(path.join(project.dir, '.nativ', 'events')).length > 0);
} finally {
  project.remove();
}
assert.equal(fs.existsSync(project.dir), false);
console.log('✔ every rule has a failing and a near-miss case');

// Each screen is read on its own region only.
import { regionSelectors } from '../scripts/studio-visual/real.mjs';
assert.deepEqual(regionSelectors('home'), ['main#main']);
assert.deepEqual(regionSelectors('customize'), ['main#main']);
assert.deepEqual(regionSelectors('sidebar'), ['aside.side']);
assert.deepEqual(regionSelectors('right'), ['aside[aria-label="Decisions and messages"]']);
assert.equal(regionSelectors('frame').length, 3);
console.log('✔ regions');

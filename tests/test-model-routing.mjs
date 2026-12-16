import './helpers/test-home.mjs';
import { assertNoStoreProgramStarted } from './helpers/empty-credential-store.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  resolveRole, resolveWorkerModel, resolveHelperRole, roleForTask,
} from '../dist/core/model-routing.js';

console.log('--- Starting Model Routing Tests ---');

function project(config) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-routing-test-'));
  fs.mkdirSync(path.join(dir, '.ai'));
  if (config) {
    fs.mkdirSync(path.join(dir, '.nativ'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.nativ', 'config.json'), JSON.stringify(config));
  }
  return dir;
}

const catalog = [
  { id: 'small', label: 'S', efforts: null, tier: 1 },
  { id: 'mid', label: 'M', efforts: null, tier: 2 },
  { id: 'big', label: 'B', efforts: null, tier: 3, locked: true },
  { id: 'top', label: 'T', efforts: null, tier: 3 },
];

// Unset model resolves to null; nothing is invented.
const plain = project();
assert.equal(resolveWorkerModel(plain, { complexity: 'complex' }), null);
assert.equal(resolveRole(plain, 'worker', {}).model, null);

const roles = {
  worker: { provider: 'claude-cli', model: 'mid', effort: 'high' },
  documenter: { provider: 'claude-cli', model: 'small', effort: 'low' },
};
const off = project({ roles });
assert.deepEqual(
  resolveRole(off, 'worker', { complexity: 'standard' }),
  { provider: 'claude-cli', model: 'mid', effort: 'high', stronger: false },
);
assert.equal(roleForTask({ assignedSubagent: 'documenter' }), 'documenter');
assert.equal(resolveWorkerModel(off, { assignedSubagent: 'documenter' }), 'small');
// Toggle off: complex task keeps the configured model.
assert.equal(resolveRole(off, 'worker', { complexity: 'complex' }, catalog).model, 'mid');

// Toggle on: complex gets the best unlocked higher tier, others do not.
const on = project({ roles, routing: { allowStrongerModel: true } });
const strong = resolveRole(on, 'worker', { complexity: 'complex' }, catalog);
assert.equal(strong.model, 'top');
assert.equal(strong.stronger, true);
assert.equal(resolveRole(on, 'worker', { complexity: 'standard' }, catalog).model, 'mid');
const lockedOnly = catalog.map((m) => (m.id === 'top' ? { ...m, locked: true } : m));
assert.equal(resolveRole(on, 'worker', { complexity: 'complex' }, lockedOnly).stronger, false);

// Resolved fields, one by one, and the null cases.
assert.equal(strong.provider, 'claude-cli');
assert.equal(strong.effort, 'high');
assert.equal(resolveRole(on, 'documenter', { complexity: 'complex' }, catalog).model, 'top');
assert.equal(resolveRole(on, 'documenter', { complexity: 'simple' }, catalog).model, 'small');
assert.equal(resolveRole(on, 'worker', { complexity: 'complex' }, []).model, 'mid');
assert.equal(resolveRole(on, 'worker', {}, catalog).stronger, false);
assert.equal(resolveRole(plain, 'worker', { complexity: 'complex' }, catalog).model, null);
assert.equal(resolveRole(plain, 'worker', {}).effort, null);
assert.equal(resolveRole(plain, 'architect', {}).provider, 'claude-cli');
assert.equal(roleForTask({ assignedSubagent: 'backend' }), 'worker');
assert.equal(roleForTask({}), 'worker');
const atTop = project({ roles: { worker: { provider: 'claude-cli', model: 'top', effort: null } },
  routing: { allowStrongerModel: true } });
assert.equal(resolveRole(atTop, 'worker', { complexity: 'complex' }, catalog).stronger, false);
assert.equal(resolveRole(atTop, 'worker', { complexity: 'complex' }, catalog).model, 'top');

// Helpers share the worker's provider, model and effort.
assert.deepEqual(resolveHelperRole(strong), strong);

// Supervisor: explicit model wins; an unset role leaves the cli without --model.
const { AgentSupervisor } = await import('../dist/runner/agent-supervisor.js');
const root = project({ roles });
fs.mkdirSync(path.join(root, '.ai'), { recursive: true });
const task = (id, complexity) => ({
  id, title: id, description: 'd', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], status: 'pending', verificationCommand: 'node -e "0"', ...(complexity ? { complexity } : {}),
});
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify({
  projectName: 'r', overallStatus: 'in_progress', activeMilestoneId: 'm1', lastUpdated: new Date().toISOString(),
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [
    task('t-standard', 'standard'), task('t-explicit', 'complex'),
  ] }],
}));
const brokenClient = () => ({ messages: { stream() { throw new Error('offline'); }, create() { throw new Error('offline'); } } });
const sup = new AgentSupervisor({ cwd: root, anthropicClientFactory: brokenClient });
const run = (taskId, extra) =>
  sup.dispatch({ taskId, runnerEngine: 'native', useWorktree: false, timeoutSeconds: 30, ...extra });
assert.equal((await run('t-standard')).model, 'mid');
assert.equal((await run('t-explicit', { model: 'claude-custom-1' })).model, 'claude-custom-1');
await sup.shutdown?.();

// CLI engine: a stub `claude` on PATH lets dispatch build the real command without the real CLI.
const stubDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-claude-stub-'));
const stubName = process.platform === 'win32' ? 'claude.cmd' : 'claude';
fs.writeFileSync(path.join(stubDir, stubName), process.platform === 'win32' ? '@exit /b 0\r\n' : '#!/bin/sh\nexit 0\n');
fs.chmodSync(path.join(stubDir, stubName), 0o755);
const savedPath = process.env.PATH;
process.env.PATH = `${stubDir}${path.delimiter}${savedPath}`;
try {
  const cliSup = new AgentSupervisor({ cwd: root });
  const cliRun = (taskId, extra) =>
    cliSup.dispatch({ taskId, runnerEngine: 'cli', useWorktree: false, timeoutSeconds: 30, ...extra });
  const routed = await cliRun('t-standard');
  assert.equal(routed.model, 'mid');
  assert.match(routed.command, /^claude -p --model mid /);
  const explicitCli = await cliRun('t-explicit', { model: 'claude-custom-1' });
  assert.match(explicitCli.command, / --model claude-custom-1 /);
  await cliSup.shutdown?.();
} finally {
  process.env.PATH = savedPath;
}

console.log('Model routing tests passed.');
assertNoStoreProgramStarted('test-model-routing.mjs');

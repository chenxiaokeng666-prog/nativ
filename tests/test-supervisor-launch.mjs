import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

console.log('--- Supervisor starts agents through the selected launcher ---');

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (rel) => import(pathToFileURL(path.join(repoRoot, 'dist', rel)).href);
const { AgentSupervisor } = await load('runner/agent-supervisor.js');
const { CODEX_UNTRUSTED_MESSAGE } = await load('runner/launchers/codex-cli.js');

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-launch-')));
execSync('git init', { cwd: dir, stdio: 'ignore' });
fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
const task = (id) => ({
  id, title: `Task ${id}`, description: 'fixture', assignedSubagent: 'backend',
  dependencies: [], targetFiles: [], status: 'in_progress', verificationCommand: '', notes: '',
});
const ids = ['t-done', 't-limit', 't-auth', 't-err', 't-lock', 't-codex', 't-gemini', 't-cmd'];
fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify({
  projectName: 'p', overallStatus: 'in_progress', activeMilestoneId: 'm1',
  lastUpdated: new Date().toISOString(),
  milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: ids.map(task) }],
}));

function setProvider(provider) {
  const roles = {};
  for (const role of ['worker', 'documenter']) roles[role] = { provider, model: 'm1', effort: null };
  fs.mkdirSync(path.join(dir, '.nativ'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.nativ', 'config.json'), JSON.stringify({ roles }));
}

const started = [];
const outcomes = {};
const fakeLauncher = (id) => ({
  id,
  start(request) {
    started.push({ id, model: request.model, cwd: request.cwd });
    const outcome = outcomes[request.env.NATIV_TASK_ID] ?? { code: 0, reason: 'done', retryAfterMs: null, sessionId: null };
    return { stop() {}, wait: async () => outcome };
  },
});
const connected = async () => ({ access: {}, catalog: {} });
const makeSup = (select) => new AgentSupervisor({
  cwd: dir, transcripts: false, queueOwnsResume: true, launch: { access: connected, select },
});
const fakeSelect = (input) => ({ ok: true, launcher: fakeLauncher(input.settings.roles[input.role].provider) });

async function settle(sup, taskId, wanted) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const run = sup.getRun(taskId);
    if (run && wanted.includes(run.status)) return run;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`${taskId} did not reach ${wanted}: ${JSON.stringify(sup.getRun(taskId))}`);
}

const supervisors = [];
try {
  setProvider('gemini-cli');
  const sup = makeSup(fakeSelect);
  supervisors.push(sup);
  await sup.dispatch({ taskId: 't-gemini', useWorktree: false });
  const gemini = await settle(sup, 't-gemini', ['completed']);
  assert.equal(gemini.provider, 'gemini-cli');
  assert.equal(started.at(-1).id, 'gemini-cli');

  outcomes['t-limit'] = { code: 1, reason: 'limit', retryAfterMs: 5000, sessionId: null };
  await sup.dispatch({ taskId: 't-limit', useWorktree: false });
  const limited = await settle(sup, 't-limit', ['paused']);
  assert.ok(limited.resumeAt || limited.pausedAt, 'limit pauses the run');

  outcomes['t-auth'] = { code: null, reason: 'auth', retryAfterMs: null, sessionId: null, message: 'sign in' };
  await sup.dispatch({ taskId: 't-auth', useWorktree: false });
  await settle(sup, 't-auth', ['paused']);
  const cards = JSON.parse(fs.readFileSync(path.join(dir, '.nativ', 'attention.json'), 'utf8')).cards;
  assert.ok(cards.some((c) => c.kind === 'provider_auth'), 'auth raises a sign-in card');

  outcomes['t-err'] = { code: 2, reason: 'error', retryAfterMs: null, sessionId: null, message: 'boom' };
  await sup.dispatch({ taskId: 't-err', useWorktree: false });
  const failed = await settle(sup, 't-err', ['failed']);
  assert.match(failed.error, /boom/);
  sup.shutdown();

  // A locked model never spawns.
  const before = started.length;
  const lockedSup = new AgentSupervisor({
    cwd: dir, transcripts: false, queueOwnsResume: true,
    launch: { access: async () => ({ access: { 'gemini-cli': { state: 'expired' } }, catalog: {} }) },
  });
  supervisors.push(lockedSup);
  await lockedSup.dispatch({ taskId: 't-lock', useWorktree: false });
  await settle(lockedSup, 't-lock', ['paused']);
  assert.equal(started.length, before, 'locked model spawned nothing');
  const locked = JSON.parse(fs.readFileSync(path.join(dir, '.nativ', 'attention.json'), 'utf8')).cards;
  assert.ok(locked.some((c) => c.kind === 'locked_model'), 'locked model card raised');
  lockedSup.shutdown();

  // Codex refuses until a real trust check exists: a sign-in pause, no spawn.
  setProvider('codex-cli');
  const codexSup = new AgentSupervisor({
    cwd: dir, transcripts: false, queueOwnsResume: true,
    launch: { access: async () => ({ access: { 'codex-cli': { state: 'connected' } }, catalog: {} }) },
  });
  supervisors.push(codexSup);
  await codexSup.dispatch({ taskId: 't-codex', useWorktree: false });
  const codex = await settle(codexSup, 't-codex', ['paused']);
  assert.equal(codex.provider, 'codex-cli');
  const authCards = JSON.parse(fs.readFileSync(path.join(dir, '.nativ', 'attention.json'), 'utf8')).cards;
  assert.ok(authCards.some((c) => c.message === CODEX_UNTRUSTED_MESSAGE), 'codex refusal card');
  codexSup.shutdown();

  // A custom command keeps running through the claude-cli path.
  setProvider('claude-cli');
  const cmdSup = new AgentSupervisor({ cwd: dir, transcripts: false });
  supervisors.push(cmdSup);
  const script = path.join(dir, 'ok.mjs');
  fs.writeFileSync(script, 'process.stdin.resume(); process.stdin.on("end", () => console.log("ok"));');
  await cmdSup.dispatch({ taskId: 't-cmd', runnerCommand: `node "${script}"`, useWorktree: false });
  const cmd = await settle(cmdSup, 't-cmd', ['completed', 'failed']);
  assert.equal(cmd.status, 'completed');
  assert.equal(cmd.provider, 'claude-cli');
  cmdSup.shutdown();
  console.log('Supervisor launch tests passed.');
} finally {
  for (const s of supervisors) s.shutdown();
  // Let child processes and pending writes release the folder on Windows.
  await new Promise((r) => setTimeout(r, 300));
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}

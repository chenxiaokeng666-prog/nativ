// Helper model, verify timeout, session context, provider registry and doctor use external state.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY',
  'NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY']) delete process.env[k];
process.env.NATIV_PROVIDER_CHILD = '1';
import { makeExternalProject, git } from './helpers/external-project.mjs';

const p = makeExternalProject();
process.env.NATIV_HOME = p.home;
process.env.NATIV_AGENT_ID = 'worker-h';
delete process.env.NATIV_RUN_ID;
const state = await import('../src/modules/state/index.ts');
const sw = await import('../src/modules/settings/settings-write.ts');
const log = await import('../src/core/activity/event-log.ts');
const hm = await import('../src/core/hooks/helper-model.ts');
const vt = await import('../src/core/verify-timeout.ts');
const sc = await import('../src/core/setup/session-context.ts');
const reg = await import('../src/providers/registry.ts');
const doc = await import('../src/tools/doctor.ts');

const st = state.resolveState(p.repo);
const planFile = state.statePath(st, 'plan');
fs.mkdirSync(path.dirname(planFile), { recursive: true });
fs.writeFileSync(planFile, JSON.stringify({
  projectName: 'x',
  milestones: [{ id: 'm1', name: 'M', tasks: [
    { id: 'tk1', title: 'probe task', status: 'in_progress', dependencies: [], targetFiles: ['a.ts'] },
  ] }],
}));
const cfgFile = sw.projectConfigPath(p.repo);
fs.mkdirSync(path.dirname(cfgFile), { recursive: true });
fs.writeFileSync(cfgFile, JSON.stringify({
  profile: 'solo',
  roles: { worker: { model: 'probe-model' } },
  verify: { timeoutMs: 123456 },
}));

fs.mkdirSync(path.join(p.repo, 'sub'));
const wt = path.join(p.tmp, 'wt');
git(p.repo, 'worktree', 'add', '-q', wt, '-b', 'w');
const dirs = [p.repo, path.join(p.repo, 'sub'), wt];
const norm = (s) => path.resolve(s).toLowerCase();

for (const dir of dirs) {
  const root = state.resolveProjectRoot(dir);
  // Helper model: settings read from the settings dir, violation written to external state.
  const msg = hm.helperModelMessage({ root, agentType: 'worker', toolInput: { model: 'other' } });
  assert.match(msg, /probe-model/, `helper model from ${dir}`);
  assert.equal(hm.helperModelMessage({ root, agentType: 'worker', toolInput: { model: 'probe-model' } }), null);
  const tag = path.basename(dir);
  const payload = { session_id: `s-${tag}`, tool_use_id: `u-${tag}`, cwd: dir };
  await hm.recordHelperViolation(root, payload, 'warn');
  hm.emitSpawnEvent({ session_id: `s-${tag}`, tool_name: 'Agent', cwd: dir,
    tool_input: { subagent_type: 'worker', description: 'd', prompt: 'p' } }, dir);
  const events = log.readEvents(dir).events;
  assert.ok(events.some((e) => e.kind === 'violation' && e.lane.session === `s-${tag}`),
    `violation event written from ${dir}`);

  // Verify timeout: config read from external settings.
  const t = vt.resolveVerifyTimeout(dir, { verificationCommand: 'node x' });
  assert.deepEqual(t, { ms: 123456, source: 'config' }, `timeout from ${dir}`);

  // Session context: plan read from external state.
  const ctx = sc.buildSessionContext(dir);
  assert.ok(ctx && ctx.includes('probe task'), `session context from ${dir}`);
  let printed = '';
  sc.runSessionContext(dir, (s) => { printed += s; });
  assert.match(printed, /probe task/, `hook context from ${dir}`);

  // Registry: cooldown written and read; provider config read.
  assert.equal(reg.loadProviderConfig(dir).profile, 'solo', `provider config from ${dir}`);
  reg.setProviderCooldown(dir, 'claude-cli', 60000);
  assert.ok(reg.providerCooldownRemaining(dir, 'claude-cli') > 0, `cooldown from ${dir}`);
  assert.ok(Array.isArray(reg.resolveProviderChain('worker', dir)), `chain from ${dir}`);

  // Doctor: reads the external plan.
  const checks = await doc.collectChecks(root, { hasBinary: () => false, runVersion: () => ({ ok: false, output: '' }) });
  assert.equal(checks.find((c) => c.id === 'project').status, 'ok', `doctor project from ${dir}`);
  const run = await doc.runDoctorChecks(dir, { hasBinary: () => false, runVersion: () => ({ ok: false, output: '' }) });
  assert.equal(norm(run.report.root), norm(p.repo), `doctor root from ${dir}`);
}
for (const d of [p.repo, wt, path.join(p.repo, 'sub')]) {
  assert.equal(fs.existsSync(path.join(d, '.ai')), false, `no .ai in ${d}`);
  assert.equal(fs.existsSync(path.join(d, '.nativ')), false, `no .nativ in ${d}`);
}
git(p.repo, 'worktree', 'remove', '--force', wt);
// Doctor's child probes can still hold the repo dir for a moment on Windows.
for (let i = 0; ; i++) {
  try {
    p.cleanup();
    break;
  } catch (err) {
    assert.ok(i < 20, `cleanup kept failing: ${err.message}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}
console.log('state callers h ok');

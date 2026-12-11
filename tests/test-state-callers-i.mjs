// MCP part and plan tools, harness integrity, db diff and plan utils use external state.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY',
  'NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY']) delete process.env[k];
process.env.NATIV_PROVIDER_CHILD = '1';
import { makeExternalProject, git } from './helpers/external-project.mjs';

const p = makeExternalProject();
process.env.NATIV_HOME = p.home;
process.env.NATIV_AGENT_ID = 'worker-i';
delete process.env.NATIV_RUN_ID;
const state = await import('../src/modules/state/index.ts');
const parts = await import('../src/mcp/tools-parts.ts');
const planTools = await import('../src/mcp/tools-plan.ts');
const hi = await import('../src/core/harness-integrity.ts');
const diff = await import('../src/db/diff.ts');
const pu = await import('../src/server/plan-utils.ts');

const st = state.resolveState(p.repo);
const write = (name, data) => {
  const file = state.statePath(st, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data));
  return file;
};
write('plan', {
  projectName: 'x',
  milestones: [{ id: 'm1', name: 'M', tasks: [
    { id: 'tk1', title: 'probe task', status: 'pending', dependencies: [], targetFiles: ['a.ts'],
      assignedSubagent: 'ghostrole' },
  ] }],
});
write('dbSchema', { engine: 'sqlite', tables: [{ name: 'probe_table', columns: [
  { name: 'id', type: 'integer', primaryKey: true, nullable: false }], indexes: [], foreignKeys: [] }] });
// A token-shaped string, built at run time, in external state.
const part = 'A'.repeat(12);
write('context', `token eyJ${part}.eyJ${part}.eyJ${part}\n`);

fs.mkdirSync(path.join(p.repo, 'sub'));
const wt = path.join(p.tmp, 'wt');
git(p.repo, 'worktree', 'add', '-q', wt, '-b', 'w');
const dirs = [p.repo, path.join(p.repo, 'sub'), wt];

function makeTools(dir) {
  const tools = {};
  const ctx = { targetDir: dir, chooseCompleteDir: (r) => r,
    registerNativTool: (name, _meta, handler) => { tools[name] = handler; } };
  parts.registerPartTools(ctx);
  planTools.registerPlanTools(ctx);
  return tools;
}
const text = (res) => res.content.map((c) => c.text).join('\n');

let n = 0;
for (const dir of dirs) {
  n += 1;
  const tools = makeTools(dir);
  // Plan utils: read.
  assert.equal(pu.readPlan(dir).milestones[0].tasks[0].id, 'tk1', `readPlan from ${dir}`);
  assert.equal(pu.AI_DIR, state.LEGACY_DIRS.state);
  // Db diff: contract reads (structure only, no database connection).
  assert.equal(diff.loadContractEngine(dir), 'sqlite', `contract engine from ${dir}`);
  assert.equal(diff.loadContractTables(dir)[0].name, 'probe_table', `contract tables from ${dir}`);
  assert.equal(diff.CONTRACT_SCHEMA_PATH.split(path.sep).join('/'), state.legacyRelPath('dbSchema'));
  // Harness integrity: reads plan, guides and scans external state.
  const findings = hi.checkHarnessIntegrity(state.resolveProjectRoot(dir));
  assert.ok(findings.some((f) => /ghostrole/.test(f.message)), `missing guide found from ${dir}`);
  assert.ok(findings.some((f) => f.category === 'secret' && /context/.test(f.id)),
    `secret in external state found from ${dir}`);
  // MCP read tools.
  const dg = await tools.digest({});
  assert.ok(!dg.isError, `digest from ${dir}`);
  assert.ok(text(await tools.queue_status({})).length > 0, `queue_status from ${dir}`);
  assert.ok(!(await tools.scorecard({})).isError, `scorecard from ${dir}`);
  assert.match(text(await tools.inbox({})), /No new messages/, `inbox from ${dir}`);
  // MCP write tools.
  const lesson = await tools.learn_propose({ insight: `lesson ${n}` });
  assert.ok(!lesson.isError, `learn_propose from ${dir}: ${text(lesson)}`);
  const finding = await tools.finding_add({ taskId: 'tk1', kind: 'defect', severity: 'low' });
  assert.ok(!finding.isError, `finding_add from ${dir}: ${text(finding)}`);
  const prop = await tools.plan_propose({ taskId: 'tk1', notes: `note ${n}`, reason: 'probe' });
  assert.ok(!prop.isError, `plan_propose from ${dir}: ${text(prop)}`);
  const changes = JSON.parse(fs.readFileSync(state.statePath(st, 'planChanges'), 'utf8'));
  assert.ok(JSON.stringify(changes).includes(`note ${n}`), `plan change stored externally from ${dir}`);
}
const learned = fs.readFileSync(state.statePath(st, 'learnings'), 'utf8');
for (const i of [1, 2, 3]) assert.ok(learned.includes(`lesson ${i}`), `lesson ${i} stored externally`);

for (const d of dirs) {
  assert.equal(fs.existsSync(path.join(d, state.LEGACY_DIRS.state)), false, `no state dir in ${d}`);
  assert.equal(fs.existsSync(path.join(d, state.LEGACY_DIRS.settings)), false, `no settings dir in ${d}`);
}
git(p.repo, 'worktree', 'remove', '--force', wt);
p.cleanup();
console.log('state callers i ok');

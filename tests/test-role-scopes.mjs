import assert from 'node:assert/strict';
import { evaluateHookPayload } from '../dist/core/enforcement.js';

delete process.env.NATIV_ROLE;
const B = String.fromCharCode(92);
const bs = (x) => x.split('/').join(B);
const cwd = process.cwd();
const run = (file_path, agent_type, mode, tool_name = 'Write') =>
  evaluateHookPayload({ tool_name, tool_input: { file_path }, agent_type, cwd }, { mode }).output;
const denied = (o) => o?.hookSpecificOutput?.permissionDecision === 'deny';

for (const mode of ['off', 'warn', 'block']) {
  for (const t of ['researcher', 'nativ:researcher']) {
    for (const tool of ['Write', 'Edit', 'MultiEdit', 'NotebookEdit']) {
      assert.ok(denied(run('docs/a.md', t, mode, tool)), `${t} ${tool} ${mode}`);
    }
  }
}
for (const t of ['documenter', 'nativ:documenter']) {
  for (const f of ['README.md', 'docs/a/b.md', bs('docs/a.md'), 'CHANGELOG.md']) {
    assert.equal(run(f, t, 'block'), null, `${t} ${f}`);
  }
  const bad = ['AGENTS.md', 'docs/../AGENTS.md', bs('docs/../AGENTS.md'), 'src/x.ts', '.ai/x.json',
    'docs/../.ai/master_plan.json', '/etc/passwd', bs('C:/Windows/x.md'), 'templates/claude-agents/a.md'];
  for (const f of bad) {
    for (const mode of ['off', 'block']) assert.ok(denied(run(f, t, mode)), `${t} ${f} ${mode}`);
  }
}
assert.ok(denied(run('/abs/elsewhere/README.md', 'documenter', 'off')));
assert.equal(denied(run('docs/a.md', 'other:researcher', 'off')), false);
const rule = (f, t) => evaluateHookPayload({ tool_name: 'Write', tool_input: { file_path: f }, agent_type: t, cwd }, { mode: 'block' }).result?.rule;
assert.equal(rule('src/x.ts', 'documenter'), 'role_scope');
assert.equal(rule('docs/a.md', 'researcher'), 'role_scope');
console.log('role scopes ok');

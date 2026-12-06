import assert from 'node:assert/strict';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { runHookCheck } from '../dist/commands/hook.js';
import { shellEditReason } from '../dist/core/shell-edit-guard.js';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tracked = (p) => p === 'src/index.ts' || p === 'package.json';

// Pure rule checks.
const flagged = [
  "sed -i 's/a/b/' src/index.ts",
  'perl -pi -e "s/a/b/" src/index.ts',
  'echo hi > src/index.ts',
  'cat x >> package.json',
  'echo x | tee src/index.ts',
  `node -e "require('fs').writeFileSync('src/index.ts', '')"`,
  `python -c "open('src/index.ts', 'w').write('')"`,
];
for (const cmd of flagged) assert.ok(shellEditReason(cmd, tracked), `should flag: ${cmd}`);

const passed = [
  'npx prettier --write src/index.ts',
  'npx eslint --fix src',
  'npm run build',
  'cat src/index.ts',
  'grep -n foo src/index.ts',
  'git status',
  'npx tsx tests/test-x.mjs 2>&1',
  'npm test > out.log',
  'echo hi > /dev/null',
  "sed -n '1,5p' src/index.ts",
  `node -e "console.log(1)"`,
];
for (const cmd of passed) assert.equal(shellEditReason(cmd, tracked), null, `should pass: ${cmd}`);

// Hook wiring: worker role only, deny in block, context in warn.
async function hook(payload, options) {
  let out = '';
  const input = Readable.from([JSON.stringify(payload)]);
  await runHookCheck(repo, { input, output: (t) => (out += t), ...options });
  return out ? JSON.parse(out) : null;
}

const write = { tool_name: 'Bash', tool_input: { command: 'echo x > package.json' }, cwd: repo };
const blocked = await hook({ ...write, agent_type: 'worker' }, { mode: 'block' });
assert.equal(blocked.hookSpecificOutput.permissionDecision, 'deny');
assert.match(blocked.hookSpecificOutput.permissionDecisionReason, /shell edit guard/);

const warned = await hook({ ...write, agent_type: 'worker' }, { mode: 'warn' });
assert.match(warned.hookSpecificOutput.additionalContext, /warning only/);

const fresh = { ...write, tool_input: { command: 'echo x > not-tracked-file.tmp' } };
assert.equal(await hook({ ...fresh, agent_type: 'worker' }, { mode: 'block' }), null);

const read = { ...write, tool_input: { command: 'git status' }, agent_type: 'worker' };
assert.equal(await hook(read, { mode: 'block' }), null);

console.log('shell-edit-guard: ok');

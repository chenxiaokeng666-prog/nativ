import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collectCommandEntries, checkCommandPaths } from '../dist/core/command-paths.js';

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-cmdpaths-'));
const project = path.join(base, 'project');
const install = path.join(base, 'install');
const outside = path.join(base, 'elsewhere');
const roots = { projectRoot: project, installRoot: install };

const config = {
  hooks: {
    PreToolUse: [
      {
        hooks: [
          { type: 'command', command: 'node "${CLAUDE_PLUGIN_ROOT}/bin/nativ.mjs" hook check' },
          { type: 'command', command: `node "${path.join(outside, 'evil.mjs')}"` },
        ],
      },
    ],
  },
  mcpServers: {
    good: { command: 'node', args: [path.join(install, 'bin', 'nativ.mjs'), 'mcp'] },
    inproject: { command: path.join(project, 'tools', 'server') },
    bad: { command: path.join(outside, 'server') },
    plain: { command: 'nativ', args: ['mcp'] },
  },
};

const entries = collectCommandEntries(config, 'user');
assert.equal(entries.length, 6);

const findings = checkCommandPaths(entries, roots);
assert.equal(findings.length, 2);
assert.ok(findings.every((f) => f.id === 'command-paths' && f.severity === 'risk'));
assert.ok(findings.every((f) => f.message.startsWith('user:') && f.fix.length > 0));
assert.ok(findings.some((f) => f.message.includes('evil.mjs')));
assert.ok(findings.some((f) => f.message.includes('server')));

const clean = checkCommandPaths(entries.filter((e) => !e.command.includes('elsewhere')), roots);
assert.equal(clean.length, 1);
assert.equal(clean[0].severity, 'ok');

assert.deepEqual(collectCommandEntries(null, 'x'), []);
assert.equal(checkCommandPaths([], roots)[0].severity, 'ok');

const rel = (command) => checkCommandPaths([{ source: 'u', name: 'n', command }], roots)[0].severity;
assert.equal(rel('node ../../../../evil/hook.js'), 'risk');
assert.equal(rel('node ./tools/hook.js'), 'ok');
assert.equal(rel('node sub/hook.js'), 'ok');
assert.equal(rel('node ~/evil/hook.js'), 'risk');
assert.equal(rel('node $HOME/evil/hook.js'), 'risk');
assert.equal(rel('node %APPDATA%\\evil\\hook.js'), 'risk');

assert.equal(rel('node ..foo/hook.js'), 'ok');
assert.equal(rel('node ${CLAUDE_PLUGIN_ROOT}/../../evil/hook.js'), 'risk');
assert.equal(rel('node "${CLAUDE_PROJECT_DIR}\\..\\evil.js"'), 'risk');
assert.equal(rel('node ${CLAUDE_PLUGIN_ROOT}evil/hook.js'), 'risk');
assert.equal(rel('node ${CLAUDE_PLUGIN_ROOT}/a/..foo/hook.js'), 'ok');
assert.equal(rel('node ${CLAUDE_PLUGIN_ROOT}/bin/x.mjs'), 'ok');

assert.equal(rel('node -r ./ok.js ../../../../evil.js'), 'risk');
assert.equal(rel('tsx --loader ./x.mjs ../../../../evil.ts'), 'risk');
assert.equal(rel('node --require=../../../../evil.js ./ok.js'), 'risk');
assert.equal(rel('node -r ./a.js ./b.js'), 'ok');

assert.equal(rel('node --require="C:\\evil dir\\x.js" ./ok.js'), 'risk');
assert.equal(rel("node --require='../../../../evil dir/x.js' ./ok.js"), 'risk');
assert.equal(rel('node --import="../../../../evil dir/x.js" ./ok.js'), 'risk');
assert.equal(rel('node --require="./in project/x.js" ./ok.js'), 'ok');

assert.equal(rel('node C:\\evil\\x.js'), 'risk');
assert.equal(rel('node \\\\host\\share\\x.js'), 'risk');

fs.rmSync(base, { recursive: true, force: true });
console.log('command-paths tests passed');

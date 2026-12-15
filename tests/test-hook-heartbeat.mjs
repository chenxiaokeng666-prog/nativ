import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendEvent, lastHookRuns } from '../dist/core/activity/event-log.js';
import { analyzeMcpList, heartbeatChecks, hookedClis } from '../dist/tools/doctor-checks.js';

const cli = fileURLToPath(new URL('../bin/cli.js', import.meta.url));
const project = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-heartbeat-'));
  fs.mkdirSync(path.join(dir, '.nativ'));
  fs.mkdirSync(path.join(dir, '.ai'));
  return dir;
};
const dirs = [];
const event = (at, extra = {}) => ({
  v: 1, at, src: 'hook', lane: { id: 's:x', session: 'x' }, kind: 'tool', data: { name: 'Bash', ok: true }, ...extra,
});

try {
  // A hook names the CLI that called it on the event it records.
  const a = project();
  dirs.push(a);
  const payload = JSON.stringify({
    hook_event_name: 'PostToolUse', session_id: 'codex-1', cwd: a,
    tool_name: 'Bash', tool_input: { command: 'ls' }, tool_response: {},
  });
  const run = spawnSync(process.execPath, [cli, 'hook', 'event', '--cli', 'codex'], {
    input: payload, encoding: 'utf8', cwd: a, timeout: 30_000,
  });
  assert.equal(run.status, 0);
  const runs = lastHookRuns(a, ['codex']);
  assert.ok(runs.codex, 'the codex hook event is found by its CLI');

  // Latest run per CLI; events from before hooks named their CLI are skipped.
  const b = project();
  dirs.push(b);
  appendEvent(b, event('2026-12-01T10:00:00.000Z', { cli: 'claude' }));
  appendEvent(b, event('2026-12-01T11:00:00.000Z', { cli: 'codex' }));
  appendEvent(b, event('2026-12-01T12:00:00.000Z', { cli: 'claude' }));
  appendEvent(b, event('2026-12-01T13:00:00.000Z'));
  assert.deepEqual(lastHookRuns(b, ['claude', 'codex', 'cursor']), {
    claude: '2026-12-01T12:00:00.000Z', codex: '2026-12-01T11:00:00.000Z',
  });

  // Doctor: the CLIs whose hooks are in place, then each one's last reported run.
  const checks = [
    { id: 'hooks:codex', status: 'ok', message: '' }, { id: 'hooks:codex-trust', status: 'info', message: '' },
    { id: 'hooks:gemini', status: 'info', message: '' }, { id: 'claude-plugin', status: 'ok', message: '' },
  ];
  assert.deepEqual(hookedClis(checks), ['codex', 'claude']);
  const now = Date.parse('2026-12-01T12:03:00.000Z');
  const beats = heartbeatChecks(b, ['claude', 'cursor', 'codex'], now);
  assert.deepEqual(beats.map((c) => [c.id, c.status]), [
    ['heartbeat:claude', 'ok'], ['heartbeat:cursor', 'info'], ['heartbeat:codex', 'ok'],
  ]);
  assert.equal(beats[0].message, 'Claude Code hooks ran 3 minutes ago');
  assert.match(beats[1].message, /Cursor hooks are in place but have not reported a run yet\. .*nativ update --cli cursor/);
  assert.match(heartbeatChecks(a, ['claude'], now)[0].message, /check the nativ plugin with \/plugin/);
  assert.deepEqual(heartbeatChecks(a, [], now), []);

  // The plugin's MCP server counts; an untrusted folder is a setup step, not a failure.
  const plugin = (state) => analyzeMcpList(`plugin:nativ:nativ: node /x/bin/nativ.mjs mcp - ${state}\n`);
  assert.deepEqual(plugin('✔ Connected').map((c) => [c.id, c.status]), [['mcp-connected', 'ok']]);
  assert.deepEqual(plugin('- Not checked (folder not trusted; run `claude` here)').map((c) => [c.id, c.status]),
    [['mcp-untrusted', 'warn']]);
  assert.deepEqual(plugin('✖ Failed to connect').map((c) => c.status), ['fail']);
  assert.equal(analyzeMcpList('other: x - ✔ Connected\n')[0].id, 'mcp-listed');
  const both = analyzeMcpList('plugin:nativ:nativ: a - ✖ Failed to connect\nnativ: nativ mcp - ✔ Connected\n');
  assert.deepEqual(both.map((c) => c.status), ['ok'], 'a project or user server is read first');
} finally {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
}

console.log('hook heartbeat: ok');

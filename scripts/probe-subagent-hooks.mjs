#!/usr/bin/env node
// Probe: does PreToolUse inside a subagent carry agent_id and agent_type?
// Runs in a temp directory; records key names and agent fields only.
// Usage: node scripts/probe-subagent-hooks.mjs [--dry-run]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DRY = process.argv.includes('--dry-run');
const fwd = (p) => p.split(path.sep).join('/');

const RECORDER = `
const fs = require('node:fs');
let raw = '';
process.stdin.on('data', (c) => { raw += c; });
process.stdin.on('end', () => {
  let p = {};
  try { p = JSON.parse(raw); } catch { p = {}; }
  const row = {
    event: p.hook_event_name, tool: p.tool_name,
    has_agent_id: typeof p.agent_id === 'string',
    agent_type: typeof p.agent_type === 'string' ? p.agent_type : null,
    keys: Object.keys(p),
  };
  fs.appendFileSync(process.argv[2], JSON.stringify(row) + String.fromCharCode(10));
});
`;

function buildSettings(recorder, log) {
  const command = `node "${fwd(recorder)}" "${fwd(log)}"`;
  const hook = { type: 'command', command, timeout: 30 };
  const hooks = { PreToolUse: [{ matcher: '*', hooks: [hook] }] };
  return { permissions: { allow: ['Bash(echo:*)', 'Agent', 'Task'] }, hooks };
}

function readRows(log) {
  if (!fs.existsSync(log)) return [];
  return fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

function summarize(rows) {
  const inner = rows.filter((r) => r.tool === 'Bash');
  const outer = rows.filter((r) => r.tool !== 'Bash');
  return {
    outerCalls: outer.length,
    innerCalls: inner.length,
    agent_id: inner.some((r) => r.has_agent_id) ? 'yes' : 'no',
    agent_type: inner.some((r) => r.agent_type) ? 'yes' : 'no',
    innerAgentTypes: inner.map((r) => r.agent_type),
    innerKeys: inner[0] ? inner[0].keys : [],
  };
}

function setup(root) {
  const recorder = path.join(root, 'recorder.cjs');
  const log = path.join(root, 'rows.jsonl');
  const settings = path.join(root, 'settings.json');
  fs.writeFileSync(recorder, RECORDER);
  fs.writeFileSync(settings, JSON.stringify(buildSettings(recorder, log)));
  return { recorder, log, settings };
}

function dryRun(root) {
  const { recorder, log } = setup(root);
  const sample = { hook_event_name: 'PreToolUse', tool_name: 'Bash', agent_id: 'x', agent_type: 'probe' };
  spawnSync(process.execPath, [recorder, log], { input: JSON.stringify(sample) });
  const s = summarize(readRows(log));
  if (s.agent_id !== 'yes' || s.agent_type !== 'yes') throw new Error('recorder missed fields');
  console.log('dry run ok', JSON.stringify(s));
}

function liveRun(root) {
  const { log, settings } = setup(root);
  const agents = { prober: { description: 'Runs one echo', prompt: 'Run: echo hi' } };
  const prompt = 'Use the prober subagent once to run `echo hi`, then reply done.';
  const args = ['-p', prompt, '--settings', settings, '--agents', JSON.stringify(agents),
    '--max-turns', '6', '--output-format', 'text'];
  const r = spawnSync('claude', args, { cwd: root, encoding: 'utf8', timeout: 240000 });
  console.log('claude exit', r.status);
  console.log(JSON.stringify(summarize(readRows(log)), null, 2));
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-subagent-'));
try {
  if (DRY) dryRun(root);
  else liveRun(root);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

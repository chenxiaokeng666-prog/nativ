// Hook entry points, notify and stop read and write external state; hooks stay quiet without state.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
// Stay offline: no provider keys, no notify targets, and a provider child never starts another.
for (const k of ['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY',
  'NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY',
  'NATIV_NOTIFY_WEBHOOK', 'NATIV_NOTIFY_COMMAND']) delete process.env[k];
process.env.NATIV_PROVIDER_CHILD = '1';
import { makeExternalProject, git } from './helpers/external-project.mjs';
import { makeTmpRoot } from './helpers/tmp-root.mjs';

const p = makeExternalProject();
process.env.NATIV_HOME = p.home;
process.env.NATIV_AGENT_ID = 'worker-e';
delete process.env.NATIV_RUN_ID;
delete process.env.NATIV_ROLE;
const state = await import('../src/modules/state/index.ts');
const hook = await import('../src/commands/hook.ts');
const hookEvent = await import('../src/commands/hook-event.ts');
const hookInbox = await import('../src/commands/hook-inbox.ts');
const notify = await import('../src/commands/notify.ts');
const stop = await import('../src/commands/stop.ts');
const inbox = await import('../src/core/inbox.ts');
const log = await import('../src/core/activity/event-log.ts');
const stopFlag = await import('../src/core/stop-flag.ts');

const st = state.resolveState(p.repo);
fs.mkdirSync(path.dirname(state.statePath(st, 'plan')), { recursive: true });
fs.writeFileSync(state.statePath(st, 'plan'), JSON.stringify({ projectName: 'x', milestones: [] }));
fs.mkdirSync(path.join(p.repo, 'sub'));
const wt = path.join(p.tmp, 'wt');
git(p.repo, 'worktree', 'add', '-q', wt, '-b', 'w');
const dirs = [p.repo, path.join(p.repo, 'sub'), wt];

const run = async (fn) => {
  const out = [];
  const origLog = console.log;
  console.log = (...a) => out.push(a.join(' '));
  try { await fn(); } finally { console.log = origLog; }
  return out.join('\n');
};
const checkAnswer = async (cwd, tool, input) => {
  let text = '';
  const payload = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: tool,
    tool_input: input, cwd, session_id: 's1' });
  await hook.runHookCheck(undefined, { input: Readable.from([payload]),
    output: (t) => { text += t; }, mode: 'block' });
  return text ? JSON.parse(text).hookSpecificOutput : null;
};
const setStdin = (text) => Object.defineProperty(process, 'stdin',
  { value: Readable.from([Buffer.from(text)]), configurable: true });
const eventPayload = (cwd, session) => JSON.stringify({ hook_event_name: 'PostToolUse',
  tool_name: 'Read', cwd, session_id: session, tool_input: { file_path: 'a.ts' }, tool_response: {} });

// stop: sets, denies through the hook, and clears the flag in external state from every root.
for (const dir of dirs) {
  await run(() => stop.runStop(dir, {}));
  const flag = stopFlag.stopFilePath(p.repo);
  assert.ok(fs.existsSync(flag), `stop flag set from ${dir}`);
  assert.ok(flag.startsWith(st.stateDir), 'stop flag lives in external state');
  const ans = await checkAnswer(dir, 'Write', { file_path: path.join(dir, 'a.ts') });
  assert.equal(ans?.permissionDecision, 'deny', `hook reads the stop flag from ${dir}`);
  await run(() => stop.runStop(dir, { clear: true }));
  assert.equal(fs.existsSync(flag), false, `stop cleared from ${dir}`);
}

// hook-inbox: reads pending messages and marks them delivered, from every root.
for (const dir of dirs) {
  const msg = inbox.postMessage(p.repo, 'worker-e', `hello from ${path.basename(dir)}`);
  const lines = [];
  hookInbox.runHookInbox(dir, { cli: 'claude', output: (t) => lines.push(t),
    payload: { hook_event_name: 'UserPromptSubmit', session_id: 's1', cwd: dir, prompt: 'x' } });
  assert.ok(lines.join('').includes(msg.text), `inbox message delivered from ${dir}`);
  assert.equal(inbox.pendingMessages(p.repo, 'worker-e').length, 0, 'marked delivered');
}

// hook-event: appends an activity event to external state, from every root.
for (const dir of dirs) {
  const before = log.readEvents(p.repo).events.length;
  setStdin(eventPayload(dir, 's-e'));
  await hookEvent.runHookEvent(dir, 'claude');
  assert.ok(log.readEvents(p.repo).events.length > before, `event recorded from ${dir}`);
}
assert.ok(fs.existsSync(state.statePath(st, 'eventsPruneStamp')), 'prune stamp in external state');

// hook status reads the external plan and mode from every root; it has no write path.
for (const dir of dirs) {
  assert.equal(hook.getHookStatus(dir).root, p.repo, `status root from ${dir}`);
}

// notify reads its config from external state; it has no state write path.
const cfgFile = state.statePath(st, 'config');
fs.mkdirSync(path.dirname(cfgFile), { recursive: true });
fs.writeFileSync(cfgFile, JSON.stringify({ notify: {} }));
for (const dir of dirs) {
  process.exitCode = 0;
  const text = await run(() => notify.runNotifyTest(dir));
  assert.ok(text.includes('Notifications are off'), `notify reads config from ${dir}`);
  assert.equal(process.exitCode, 1);
}
process.exitCode = 0;

// End to end: external project, no in-tree .ai, payload on stdin.
for (const tool of ['Write', 'Edit']) {
  const ans = await checkAnswer(p.repo, tool, { file_path: state.statePath(st, 'plan') });
  assert.ok(ans && ['deny', 'ask'].includes(ans.permissionDecision), `${tool} to state judged`);
}
const secret = path.join(st.settingsDir, 'x.local.json').replace(/\\/g, '/');
const cat = await checkAnswer(wt, 'Bash', { command: `cat ${secret}` });
assert.equal(cat?.permissionDecision, 'deny', 'shell read of a local settings file is denied');

// Quiet: no state of either kind. Silent, exit 0, nothing created.
const bare = makeTmpRoot('bare-');
git(bare, 'init', '-q');
const homeBefore = fs.readdirSync(p.home).sort().join();
let silent = '';
await hook.runHookCheck(undefined, { input: Readable.from([JSON.stringify({
  hook_event_name: 'PreToolUse', tool_name: 'Write', cwd: bare,
  tool_input: { file_path: path.join(bare, 'a.ts') } })]), output: (t) => { silent += t; } });
assert.equal(silent, '', 'check is silent without state');
const quiet = [];
hookInbox.runHookInbox(bare, { cli: 'claude', output: (t) => quiet.push(t),
  payload: { hook_event_name: 'UserPromptSubmit', session_id: 's', cwd: bare, prompt: 'x' } });
assert.deepEqual(quiet, [], 'inbox is silent without state');
setStdin(eventPayload(bare, 's2'));
await hookEvent.runHookEvent(bare, 'claude');
assert.equal(fs.existsSync(path.join(bare, '.ai')), false, 'no .ai created in bare repo');
assert.equal(fs.existsSync(path.join(bare, '.nativ')), false, 'no .nativ created in bare repo');
assert.equal(fs.readdirSync(p.home).sort().join(), homeBefore, 'nothing created in home');
assert.equal(process.exitCode ?? 0, 0);
fs.rmSync(bare, { recursive: true, force: true });

for (const d of [p.repo, wt]) {
  assert.equal(fs.existsSync(path.join(d, '.ai')), false, `no .ai in ${d}`);
  assert.equal(fs.existsSync(path.join(d, '.nativ')), false, `no .nativ in ${d}`);
}
p.cleanup();
console.log('state callers e ok');

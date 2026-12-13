import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

console.log('--- Sign-in pause: one card per provider, auto-resume ---');

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (rel) => import(pathToFileURL(path.join(repoRoot, 'dist', rel)).href);
const { AuthWatch, AUTH_RECHECK_MS } = await load('runner/auth-pause.js');
const { PauseBook } = await load('runner/pause-resume.js');
const { raiseCard, listCards } = await load('core/attention.js');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'auth-pause-'));
fs.mkdirSync(path.join(root, '.ai'), { recursive: true });

const timers = [];
const setTimer = (fn, ms) => {
  const t = { fn, ms, cleared: false };
  timers.push(t);
  return { clear: () => { t.cleared = true; } };
};
const fire = async () => {
  const t = timers.filter((x) => !x.cleared).pop();
  t.cleared = true;
  t.fn();
  await new Promise((r) => setTimeout(r, 10));
};

let signedIn = false;
const resumed = [];
const watch = new AuthWatch(root, {
  check: async () => signedIn,
  setTimer,
  resume: (id) => resumed.push(id),
});

for (const taskId of ['task-a', 'task-b']) {
  raiseCard(root, {
    kind: 'provider_auth', provider: 'claude-cli', roles: ['worker'], runIds: [], taskIds: [taskId],
    message: 'sign in', actions: [{ id: 'sign_in', label: 'Sign in', recommended: true }],
  });
  watch.hold('claude-cli', taskId);
}
assert.equal(listCards(root).length, 1, 'one card per provider');
assert.equal(timers.length, 1, 'one re-check timer');
assert.equal(timers[0].ms, AUTH_RECHECK_MS);

await fire();
assert.deepEqual(resumed, [], 'still signed out: nothing resumes');
signedIn = true;
await fire();
assert.deepEqual(resumed.sort(), ['task-a', 'task-b']);
assert.equal(listCards(root).length, 0, 'card resolved');
assert.equal(timers.filter((t) => !t.cleared).length, 0, 'no timer once nothing is held');

// A held record has no resume timer of its own.
const book = new PauseBook(root, { setTimer });
const before = timers.length;
const record = { taskId: 'task-c', status: 'running', command: '', startedAt: '', pid: 1 };
book.holdForAuth(record);
assert.equal(timers.length, before);
assert.equal(record.status, 'paused');
assert.equal(book.get('task-c'), record);

console.log('PASS');

// One live run ends on auth: the other live run on that provider stops after its step.
const calls = [];
const handle = (name) => ({ stop: (o) => calls.push([name, o]), wait: async () => ({}) });
const live = [
  { taskId: 'task-x', provider: 'codex-cli', launch: handle('x') },
  { taskId: 'task-y', provider: 'codex-cli', launch: handle('y') },
  { taskId: 'task-z', provider: 'claude-cli', launch: handle('z') },
];
resumed.length = 0;
signedIn = false;
raiseCard(root, {
  kind: 'provider_auth', provider: 'codex-cli', roles: ['worker'], runIds: [], taskIds: ['task-x'],
  message: 'sign in', actions: [{ id: 'sign_in', label: 'Sign in', recommended: true }],
});
watch.hold('codex-cli', 'task-x');
watch.stopSiblings('codex-cli', live, 'task-x');
assert.deepEqual(calls, [['y', { afterStep: true }]], 'only the sibling on that provider stops');
assert.equal(watch.takeStopping('task-y'), true, 'its stop is read as a sign-in pause');
assert.equal(watch.takeStopping('task-z'), false);
watch.hold('codex-cli', 'task-y');
signedIn = true;
await fire();
assert.deepEqual(resumed.sort(), ['task-x', 'task-y']);
assert.equal(listCards(root).length, 0, 'card resolved');
console.log('PASS sibling stop');

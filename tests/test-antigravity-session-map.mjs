import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dist = (p) => pathToFileURL(path.resolve('dist', p)).href;
const { recordConversation, resolveConversationTask } = await import(dist('core/hooks/conversation-map.js'));
const { runSessionContext } = await import(dist('core/setup/session-context.js'));

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-conv-'));
fs.mkdirSync(path.join(root, '.ai'), { recursive: true });
const task = { id: 'task-7', status: 'in_progress', claimedBy: 'agent-a' };
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), JSON.stringify({ milestones: [{ tasks: [task] }] }));

assert.equal(recordConversation(root, 'c1', root, 'agent-a'), 'task-7');
assert.equal(resolveConversationTask(root, 'c1', root), 'task-7');

const wt = path.join(root, '.worktrees', 'task-9');
assert.equal(resolveConversationTask(root, 'unknown', wt), '9');

const payload = { hookEventName: 'SessionStart', conversationId: 'c2', cwd: wt };
let out = '';
runSessionContext(root, (t) => { out += t; }, { dialect: 'antigravity', payload });
assert.ok(out.includes('injectSteps'));
assert.equal(resolveConversationTask(root, 'c2', root), '9');

runSessionContext(root, () => {}, { dialect: 'antigravity', payload: 'broken' });
console.log('antigravity session map ok');

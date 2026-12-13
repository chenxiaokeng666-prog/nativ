import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { runHookCheck } from '../dist/commands/hook.js';
import { readEvents } from '../dist/core/activity/event-log.js';
import { fromHookPayload } from '../dist/core/activity/normalize.js';

console.log('--- Violation attribution ---');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-viol-'));
fs.mkdirSync(path.join(root, '.ai'));
fs.writeFileSync(path.join(root, '.ai', 'master_plan.json'), '{"milestones":[]}');
const wt = path.join(root, '.worktrees', 'task-task-7');
fs.mkdirSync(wt, { recursive: true });

async function call(extra) {
  const payload = {
    hook_event_name: 'PreToolUse', session_id: 's1', cwd: root, tool_name: 'Write',
    tool_input: { file_path: path.join(root, '.ai', 'db_schema.json') }, ...extra,
  };
  await runHookCheck(root, { input: Readable.from([JSON.stringify(payload)]), output: () => {}, mode: 'warn' });
}
const violations = () => readEvents(root).events.filter((e) => e.kind === 'violation');

try {
  await call({ tool_use_id: 'toolu_main' });
  let v = violations();
  assert.equal(v.length, 1);
  assert.equal(v[0].lane.id, 's:s1');
  assert.equal('task' in v[0], false, 'main session is not charged to a task');
  assert.equal(v[0].data.useId, 'toolu_main');
  console.log('  ok main-session violation has the main lane, no task, and a useId');

  await call({ agent_id: 'ag1', agent_type: 'worker', tool_use_id: 'toolu_sub' });
  v = violations();
  assert.equal(v[1].lane.id, 's:s1/a:ag1');
  assert.equal(v[1].data.useId, 'toolu_sub');
  console.log('  ok subagent violation carries its own lane');

  await call({ cwd: wt, tool_use_id: 'toolu_wt' });
  v = violations();
  assert.deepEqual(v[2].task, { id: 'task-7', via: 'worktree' });
  console.log('  ok worktree violation carries its task');

  process.env.NATIV_RUN_ID = 'r1';
  process.env.NATIV_TASK_ID = 'task-9';
  await call({ tool_use_id: 'toolu_run' });
  delete process.env.NATIV_RUN_ID;
  delete process.env.NATIV_TASK_ID;
  v = violations();
  assert.equal(v[3].lane.id, 'run:r1');
  assert.deepEqual(v[3].task, { id: 'task-9', via: 'env' });
  console.log('  ok runner violation gets the run lane and env task');

  const ev = fromHookPayload(
    { hook_event_name: 'PostToolUse', session_id: 's1', cwd: root, tool_name: 'Write',
      tool_use_id: 'toolu_main', tool_input: { file_path: 'a.ts', content: 'x' } },
    {},
  );
  assert.equal(ev.data.useId, 'toolu_main');
  const read = fromHookPayload(
    { hook_event_name: 'PostToolUse', session_id: 's1', cwd: root, tool_name: 'Read',
      tool_use_id: 'toolu_r', tool_input: { file_path: 'a.ts' } },
    {},
  );
  assert.equal('useId' in read.data, false);
  console.log('  ok write tool events carry the same useId; reads do not');

  const { attributeViolation, laneInfos } = await import('../dist/core/scorecard/attribution.js');
  const lane = { id: 's:s2', session: 's2' };
  const cmd = { at: '2026-01-01T00:00:01Z', kind: 'tool', src: 'hook', lane,
    task: { id: 'task-5', via: 'command' }, data: { tool: 'Bash' } };
  const viol = { at: '2026-01-01T00:00:02Z', kind: 'violation', src: 'hook', lane, data: {} };
  const evs = [cmd, viol];
  const culprit = attributeViolation(evs, viol, laneInfos(evs));
  assert.equal(culprit.taskId, null, 'main-session write is not charged to a touched task');
  console.log('  ok main-lane violation is not charged to a task the session touched');

  const subLane = { id: 's:s2/a:ag2', session: 's2', agent: 'ag2' };
  const subCmd = { at: '2026-01-01T00:00:03Z', kind: 'tool', src: 'hook', lane: subLane,
    task: { id: 'task-6', via: 'command' }, data: { tool: 'Bash' } };
  const subViol = { at: '2026-01-01T00:00:04Z', kind: 'violation', src: 'hook', lane: subLane,
    data: {} };
  const subEvs = [subCmd, subViol];
  const subCulprit = attributeViolation(subEvs, subViol, laneInfos(subEvs));
  assert.equal(subCulprit.lane, 's:s2/a:ag2');
  assert.equal(subCulprit.taskId, 'task-6', 'subagent violation is charged to its held task');
  console.log('  ok subagent-lane violation is charged to the task its lane held');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

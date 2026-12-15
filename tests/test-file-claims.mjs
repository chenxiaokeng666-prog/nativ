// File claims across agent CLIs: target overlap, claims recorded on a successful start, the write guard.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { targetsOverlap, overlappingTasks } from '../dist/modules/plan/index.js';
import { checkWrite } from '../dist/modules/guards/index.js';
import { readTaskClaims, recordTaskClaim } from '../dist/modules/state/index.js';
import { fromDialectPayload } from '../dist/core/activity/normalize.js';
import { claimOnStart } from '../dist/commands/hook-event.js';
import { startTask, renderStart } from '../dist/modules/app/index.js';

console.log('--- File claims ---');

const dirs = [];
const task = (id, targetFiles, extra = {}) => ({
  id, title: id, description: '', assignedSubagent: 'backend', dependencies: [], targetFiles,
  status: 'in_progress', verificationCommand: 'node -e 0', ...extra,
});

function project(tasks) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-claims-'));
  dirs.push(dir);
  fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.nativ'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify({
    version: '1.0.0', projectName: 'c', lastUpdated: '', overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks }],
  }));
  return dir;
}

const now = () => new Date().toISOString();
const write = (dir, file, session) => checkWrite({ filePath: file, toolName: 'Edit', cwd: dir, mode: 'block', session });

try {
  // Overlap
  {
    assert.equal(targetsOverlap('src/a.ts', 'src/a.ts'), true);
    assert.equal(targetsOverlap('./src/a.ts', 'src\\a.ts'), true);
    assert.equal(targetsOverlap('src/', 'src/a.ts'), true);
    assert.equal(targetsOverlap('src/api', 'src/api/users.ts'), true);
    assert.equal(targetsOverlap('src/**/*.ts', 'src/web/x.ts'), true);
    assert.equal(targetsOverlap('src/a.ts', 'src/b.ts'), false);
    assert.equal(targetsOverlap('src/api/*.ts', 'src/web/x.ts'), false);
    assert.equal(targetsOverlap('', 'src/a.ts'), false);
    const plan = { milestones: [{ tasks: [
      task('t1', ['src/a.ts', 'src/web/']), task('t2', ['src/web/x.ts'], { claimedBy: 'agent-b' }),
      task('t3', ['src/a.ts'], { status: 'completed' }), task('t4', ['docs/']),
    ] }] };
    assert.deepEqual(overlappingTasks(plan, plan.milestones[0].tasks[0]),
      [{ taskId: 't2', claimedBy: 'agent-b', targets: ['src/web/x.ts'] }]);
    console.log('  ✔ target overlap: files, folders, globs; only in-progress tasks count');
  }

  // Claims are recorded only for a start that succeeded, from Bash and from the plugin's MCP tool
  {
    const dir = project([task('t1', ['src/a.ts'], { status: 'pending' }), task('t2', ['src/b.ts'], { status: 'pending' })]);
    const post = (session, tool_name, tool_input, tool_response) => ({
      hook_event_name: 'PostToolUse', session_id: session, cwd: dir, tool_name, tool_input, tool_response,
    });
    const run = (payload, cli = 'claude') => {
      const ev = fromDialectPayload(cli, payload, {});
      return ev ? claimOnStart(dir, ev, cli, payload) : false;
    };
    assert.equal(run(post('s1', 'Bash', { command: 'nativ task start t1' },
      { stdout: '✖ Task [t1] is already claimed by agent-z', stderr: '' })), false, 'a refused start claims nothing');
    assert.equal(run(post('s1', 'Bash', { command: 'nativ task start t1' }, {})), false, 'no output, no claim');
    assert.deepEqual(readTaskClaims(dir), {});

    assert.equal(run(post('s1', 'Bash', { command: 'nativ task start t1' },
      { stdout: '\n✔ Task [\u001b[1mt1\u001b[22m] marked as ▶ in_progress\n' })), true);
    assert.equal(run(post('s2', 'mcp__plugin_nativ_nativ__nativ_task_start', { taskId: 't2' },
      [{ type: 'text', text: '✔ Task [t2] marked as ▶ in_progress' }])), true, 'plugin MCP names are recognised');
    assert.equal(run(post('s3', 'Bash', { command: 'nativ task list' }, { stdout: 'Task [t1] marked as' })), false);
    const claims = readTaskClaims(dir);
    assert.equal(claims.t1.session, 's1');
    assert.equal(claims.t1.cli, 'claude');
    assert.equal(claims.t2.session, 's2');

    assert.equal(run(post('s9', 'Bash', { command: 'nativ task start t1' },
      { stdout: '✔ Task [t1] marked as ▶ in_progress' })), true);
    assert.equal(readTaskClaims(dir).t1.session, 's9', 'the latest start of a task wins');
    console.log('  ✔ claims come from successful starts only (Bash and plugin MCP); the latest start wins');
  }

  // The write guard
  {
    const dir = project([task('t1', ['src/a.ts']), task('t2', ['src/b.ts']), task('t3', ['src/c.ts'])]);
    // No claims yet: the older rule, any in-progress task's files may be written
    assert.equal(write(dir, 'src/b.ts', 's1').decision, 'allow');

    recordTaskClaim(dir, 't1', { session: 's1', cli: 'claude', at: now() });
    recordTaskClaim(dir, 't2', { session: 's2', cli: 'codex', at: now() });

    assert.equal(write(dir, 'src/a.ts', 's1').decision, 'allow', 'own task');
    const held = write(dir, 'src/b.ts', 's1');
    assert.equal(held.decision, 'deny');
    assert.equal(held.rule, 'claimed_file');
    assert.deepEqual(held.taskIds, ['t2']);
    assert.match(held.reason, /belongs to task t2, which an agent in codex started/);
    const outside = write(dir, 'src/z.ts', 's1');
    assert.equal(outside.rule, 'out_of_scope');
    assert.deepEqual(outside.taskIds, ['t1', 't3'], 'judged by its own and the unclaimed tasks, never another session\'s');
    assert.equal(write(dir, 'src/c.ts', 's1').decision, 'allow', 'a task started outside any hook stays writable');

    assert.equal(write(dir, 'src/a.ts', 's3').rule, 'claimed_file', 'a session with no task cannot write claimed files');
    assert.equal(write(dir, 'src/c.ts', 's3').decision, 'allow', 'unclaimed in-progress files keep the older rule');
    assert.equal(write(dir, 'src/a.ts', undefined).rule, 'claimed_file');

    const warn = checkWrite({ filePath: 'src/b.ts', toolName: 'Edit', cwd: dir, mode: 'warn', session: 's1' });
    assert.equal(warn.decision, 'warn');

    recordTaskClaim(dir, 't2', { session: 's2', at: new Date(Date.now() - 5 * 3_600_000).toISOString() });
    assert.equal(write(dir, 'src/b.ts', 's3').decision, 'allow', 'a stale claim no longer holds the files');
    console.log('  ✔ own tasks allowed, other sessions\' claimed files refused, stale claims released');
  }

  // task start warns about overlapping in-progress tasks
  {
    const dir = project([task('t1', ['src/a.ts'], { claimedBy: 'agent-a' }), task('t2', ['src/a.ts', 'src/b.ts'], { status: 'pending' })]);
    const res = await startTask({ taskId: 't2', root: dir, skipPlanCheck: true }, {
      planCheck: () => null, queueOwnsLoop: () => false,
    });
    assert.equal(res.ok, true);
    assert.deepEqual(res.overlaps, [{ taskId: 't1', claimedBy: 'agent-a', targets: ['src/a.ts'] }]);
    const text = renderStart(res, 't2', dir).lines.map((l) => l.text).join('\n');
    assert.match(text, /Overlaps in-progress task \[t1\] \(claimed by agent-a\) on src\/a\.ts/);
    console.log('  ✔ task start warns about overlapping in-progress tasks');
  }
} finally {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
}
console.log('--- File claims tests passed ---');

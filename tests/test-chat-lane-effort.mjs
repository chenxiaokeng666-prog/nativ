import './helpers/test-home.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fromHookPayload } from '../src/core/activity/normalize.ts';
import { settingsWrite } from '../src/modules/settings/index.ts';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-lane-effort-'));
settingsWrite.mutateProjectConfig(root, (c) => {
  c.roles = { worker: { effort: 'high' } };
});

const start = (agent_type) => fromHookPayload(
  { hook_event_name: 'SubagentStart', session_id: 's1', agent_id: 'a1', agent_type, cwd: root },
  {},
);

assert.equal(start('worker').lane.effort, 'high');
assert.equal('effort' in start('verifier').lane, false);
assert.equal('effort' in start('Explore').lane, false);
console.log('chat-lane-effort: ok');

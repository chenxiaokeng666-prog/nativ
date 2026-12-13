import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { notifyHuman } from '../dist/core/notify.js';
import { appendEvent } from '../dist/core/activity/event-log.js';

import { fromHookPayload } from '../dist/core/activity/normalize.js';
import { recordTaskStart, recordTaskComplete, recordRoleViolation } from '../dist/core/telemetry.js';
import { localSecretsToRedact } from '../dist/providers/redact-keys.js';

console.log('--- Starting No-Secret-Sinks Tests ---');

// Fake values only; none is a real credential.
const NATIV_KEY = 'sk-ant-FAKEnativkey0123456789abcdef';
const GENERIC_KEY = 'fake-generic-key-value-98765';
const CONN = 'postgres://app:FakeDbPass9@db.example.com:5432/app';
const PASSWORD = 'FakeDbPass9';
const SECRETS = [NATIV_KEY, GENERIC_KEY, PASSWORD];

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-sinks-'));
fs.mkdirSync(path.join(dir, '.ai'), { recursive: true });
fs.mkdirSync(path.join(dir, '.nativ'), { recursive: true });
fs.writeFileSync(path.join(dir, '.nativ', 'config.json'), JSON.stringify({ notify: { webhook: 'https://hooks.example.com/x' } }));

// A fake .env holds the generic key; fake nativ variables keep the credential store unread.
fs.writeFileSync(path.join(dir, '.env'), `ANTHROPIC_API_KEY=${GENERIC_KEY}\n`);
const savedEnv = {};
for (const name of ['NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY']) {
  savedEnv[name] = process.env[name];
  process.env[name] = NATIV_KEY;
}

function assertClean(label, text) {
  for (const secret of SECRETS) assert.ok(!text.includes(secret), `${label} leaked a secret`);
}

function walk(d, out = []) {
  for (const name of fs.readdirSync(d)) {
    const p = path.join(d, name);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

try {
  // Test 1: notify body is allowlisted and masked
  {
    const calls = [];
    const fakeFetch = async (url, init) => {
      calls.push(init.body);
      return { ok: true, status: 200 };
    };
    const env = {
      ANTHROPIC_API_KEY: GENERIC_KEY,
      OPENAI_API_KEY: NATIV_KEY,
      NATIV_ANTHROPIC_API_KEY: NATIV_KEY,
      NATIV_OPENAI_API_KEY: NATIV_KEY,
      NATIV_GEMINI_API_KEY: NATIV_KEY,
    };
    const result = await notifyHuman(dir, {
      event: 'human_decision',
      taskId: 'task-1',
      escalationId: 'esc-1',
      summary: `Use ${CONN} with key ${NATIV_KEY}?`,
      question: `Is ${GENERIC_KEY} ok? password=${PASSWORD}`,
      options: [`Keep ${NATIV_KEY}`, 'Drop'],
      leaked: GENERIC_KEY,
      env: { SECRET: NATIV_KEY },
    }, { fetch: fakeFetch, env });
    assert.ok(result.sent);
    assert.equal(calls.length, 1);
    assertClean('webhook body', calls[0]);
    const body = JSON.parse(calls[0]);
    const allowed = ['event', 'taskId', 'escalationId', 'summary', 'question', 'options',
      'project', 'nextStep', 'at', 'text', 'content'];
    for (const key of Object.keys(body)) assert.ok(allowed.includes(key), `unexpected field ${key}`);
    console.log('✔ webhook body carries only allowlisted, masked fields');
  }

  // Test 2: .nativ files and the activity log stay clean
  {
    appendEvent(dir, {
      v: 1, at: new Date().toISOString(), src: 'cli', lane: { id: 'main' },
      kind: 'tool', data: { name: 'Bash', program: 'node' },
    });
    for (const file of walk(path.join(dir, '.nativ'))) {
      assertClean(path.relative(dir, file), fs.readFileSync(file, 'utf8'));
    }
    console.log('✔ .nativ files and activity log hold no secret');
  }

  // Test 3: telemetry notes and violation paths are masked
  {
    const task = { id: 'task-9', title: 'T', assignedSubagent: 'backend', notes: `see ${CONN}` };
    await recordTaskStart(dir, task);
    await recordTaskComplete(dir, task, null, `done with ${NATIV_KEY} and ${GENERIC_KEY}`);
    await recordRoleViolation(dir, {
      rule: 'secret_path', mode: 'block', tool: 'Write',
      path: `secrets/${GENERIC_KEY}/${CONN}.txt`, taskIds: ['task-9'],
    });
    const text = fs.readFileSync(path.join(dir, '.ai', 'telemetry.json'), 'utf8');
    assertClean('telemetry.json', text);
    assert.ok(text.includes('task-9'), 'telemetry was written');
    console.log('✔ telemetry notes and violation paths hold no secret');
  }

  // Test 4: secret-carrying hook tool calls reach the activity log masked
  {
    const payload = {
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      session_id: 's1',
      cwd: dir,
      tool_input: { command: `curl -H "Authorization: ${NATIV_KEY}" ${CONN} ${GENERIC_KEY}` },
      tool_response: { stdout: GENERIC_KEY },
    };
    const fileCall = { ...payload, tool_name: 'Read', tool_input: { file_path: `${dir}/${NATIV_KEY}.txt` } };
    for (const p of [payload, fileCall]) {
      const event = fromHookPayload(p, {});
      if (event) appendEvent(dir, event);
    }
    for (const file of [...walk(path.join(dir, '.ai')), ...walk(path.join(dir, '.nativ'))]) {
      assertClean(path.relative(dir, file), fs.readFileSync(file, 'utf8'));
    }
    console.log('✔ secret-carrying tool calls leave no secret under .ai or .nativ');
  }

  // The local list takes no store dependencies, and telemetry imports only it.
  {
    const src = fs.readFileSync('src/core/telemetry.ts', 'utf8');
    assert.ok(src.includes('localSecretsToRedact'), 'telemetry uses the store-free list');
    assert.ok(!/[^l]secretsToRedact|api-key|credential/i.test(src), 'telemetry never reaches the store');
    assert.equal(localSecretsToRedact.length, 1, 'no store dependency parameter');
    const list = localSecretsToRedact(dir, { NATIV_GEMINI_API_KEY: 'sk-fake-env' });
    assert.ok(list.includes('sk-fake-env') && list.includes(GENERIC_KEY));
    console.log('✔ masking local logs never opens the credential store');
  }

  console.log('--- No-Secret-Sinks Tests Passed ---');
} finally {
  for (const name of Object.keys(savedEnv)) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
  fs.rmSync(dir, { recursive: true, force: true });
}

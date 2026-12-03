import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { notifyHuman } from '../dist/core/notify.js';
import { appendEvent } from '../dist/core/activity/event-log.js';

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
    const env = { ANTHROPIC_API_KEY: GENERIC_KEY, OPENAI_API_KEY: NATIV_KEY };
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

  console.log('--- No-Secret-Sinks Tests Passed ---');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

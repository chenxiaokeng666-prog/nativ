// The gate writes check lines and pauses write paused/resumed status into the run transcript.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = (rel) => import(pathToFileURL(path.join(repo, 'dist', rel)).href);
const tmpBase = fs.realpathSync(os.tmpdir());
process.env.GIT_CEILING_DIRECTORIES = tmpBase;

const { runTaskVerificationStep } = await dist('runner/run-lifecycle.js');
const { writePauseStatus } = await dist('runner/pause-resume.js');
const { TranscriptWriter, MAX_CHECK_RAW_BYTES } = await dist('runner/transcript.js');

const dir = fs.mkdtempSync(path.join(tmpBase, 'nativ-tcs-'));
const readLines = (file) => fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
try {
  fs.mkdirSync(path.join(dir, '.ai'));
  const task = {
    id: 'task-01', title: 'T', description: '', assignedSubagent: 'backend', dependencies: [],
    targetFiles: [], status: 'in_progress', verificationCommand: '', notes: '',
  };
  const plan = () => ({
    version: '1.0.0', projectName: 'tcs', lastUpdated: '2026-01-01T00:00:00.000Z',
    overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [task] }],
  });
  const file = path.join(dir, 't.jsonl');
  const secret = 'sk-ant-supersecretvalue1234567890';
  const transcript = new TranscriptWriter(file, { secrets: [secret] });
  const record = { runId: 'r1', taskId: 'task-01', worktreeDir: dir, status: 'running', verification: null };
  const run = { record, transcript };

  const gate = async (command) => {
    task.verificationCommand = command;
    fs.writeFileSync(path.join(dir, '.ai', 'master_plan.json'), JSON.stringify(plan()));
    return runTaskVerificationStep(dir, run, task, () => {}, () => {});
  };
  assert.equal(await gate(`node -e "console.log('${secret}'); process.exit(2)"`), 'fail');
  assert.equal(await gate('node -e "process.exit(0)"'), 'pass');

  writePauseStatus(transcript, 'paused', 'owner_or_sign_in');
  writePauseStatus(transcript, 'resumed');
  writePauseStatus(null, 'paused');

  const lines = readLines(file);
  const checks = lines.filter((l) => l.kind === 'check');
  assert.deepEqual(checks.map((c) => [c.attempt, c.pass]), [[1, false], [2, true]]);
  assert.ok(checks[0].command.includes('node'));
  assert.ok(!checks[0].raw.includes(secret), 'raw is redacted');
  const states = lines.filter((l) => l.kind === 'status').map((l) => l.state);
  assert.deepEqual(states, ['paused', 'resumed']);

  const big = new TranscriptWriter(path.join(dir, 'big.jsonl'), { maxFieldChars: 10_000_000 });
  big.write('check', { command: 'x', attempt: 1, pass: false, summary: 's', raw: 'a'.repeat(300_000) });
  const raw = readLines(path.join(dir, 'big.jsonl'))[0].raw;
  assert.ok(Buffer.byteLength(raw) <= MAX_CHECK_RAW_BYTES, 'raw is capped');
  console.log('transcript check/status ok');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

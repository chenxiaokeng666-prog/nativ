// Risk ranking: path rules, task checks, line counts, ordering, the evidence section and the CLI.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  buildEvidence, fileKind, parseNumstatZ, pathReasons, rankRisk, renderEvidenceMarkdown, renderRiskText,
  summarizeRisk, taskReasons,
} from '../dist/modules/app/index.js';
import { runTaskStart, runTaskComplete } from '../dist/commands/task.js';
import { appendEvent } from '../dist/modules/insights/index.js';
import { resolveState, statePath } from '../dist/modules/state/index.js';

console.log('--- Risk ranking ---');

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dirs = [];
const codes = (reasons) => reasons.map((r) => r.code).sort();

const task = (id, extra = {}) => ({
  id, title: `Title ${id}`, description: '', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], status: 'pending', verificationCommand: 'node -e 0', ...extra,
});

function write(dir, rel, text) {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
}

const sh = (dir, cmd) => execSync(cmd, { cwd: dir, stdio: 'pipe' }).toString();

async function quiet(fn) {
  const logs = [console.log, console.error];
  console.log = () => {};
  console.error = () => {};
  try {
    return await fn();
  } finally {
    [console.log, console.error] = logs;
  }
}

// A pack task with every check clean; tests override what they need.
const packTask = (id, extra = {}) => ({
  id, title: id, milestoneId: 'm1', status: 'completed', role: 'backend', acceptanceCriteria: [],
  targetFiles: [], verificationCommand: 'x', gate: { runs: 1, failed: 0, last: { pass: true, at: '', durationMs: 1 } },
  overrides: [], scope: { source: 'recorded', base: 'abc', changed: [], outside: [] }, guardEvents: [],
  escalations: [], findings: [], verdict: { result: 'pass', at: '', findings: { high: 0, medium: 0, low: 0 }, stale: false },
  drift: { checked: true, issues: [] }, cost: null, ...extra,
});
const pack = (tasks, extra = {}) => ({ version: 1, generatedAt: '', head: null, tasks, risk: { summary: {}, files: [] }, ...extra });

const savedAgent = process.env.NATIV_AGENT_ID;
process.env.NATIV_AGENT_ID = 'agent-risk';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-risk-unit-'));
dirs.push(root);

try {
  // File kinds and path rules
  {
    assert.equal(fileKind('src/a.ts'), 'code');
    assert.equal(fileKind('src/a.test.ts'), 'test');
    assert.equal(fileKind('tests/x.mjs'), 'test');
    assert.equal(fileKind('pkg/x_test.go'), 'test');
    assert.equal(fileKind('README.md'), 'docs');
    assert.equal(fileKind('package-lock.json'), 'lock');
    assert.equal(fileKind('config.yaml'), 'other');

    assert.deepEqual(codes(pathReasons('.env.production', root)), ['secret']);
    assert.deepEqual(codes(pathReasons('.ai/api_contracts.json', root)), ['contract_state']);
    assert.deepEqual(codes(pathReasons('.claude/settings.json', root)), ['agent_config']);
    assert.deepEqual(codes(pathReasons('.cursor/hooks.json', root)), ['agent_config']);
    assert.deepEqual(codes(pathReasons('CLAUDE.md', root)), ['agent_instructions']);
    assert.deepEqual(codes(pathReasons('src/auth/session.ts', root)), ['security']);
    assert.deepEqual(codes(pathReasons('src/lib/jwt.ts', root)), ['security']);
    assert.deepEqual(codes(pathReasons('db/migrations/001_init.sql', root)), ['database']);
    assert.deepEqual(codes(pathReasons('.github/workflows/ci.yml', root)), ['ci']);
    assert.deepEqual(codes(pathReasons('package.json', root)), ['dependencies']);
    assert.deepEqual(codes(pathReasons('src/author.ts', root)), [], 'auth must be a whole word');
    assert.deepEqual(codes(pathReasons('tests/auth.test.ts', root)), [], 'tests are not a security area');
    assert.deepEqual(codes(pathReasons('docs/session.md', root)), []);
    console.log('  ✔ file kinds and path rules');
  }

  // Task checks and numstat parsing
  {
    assert.deepEqual(codes(taskReasons(packTask('t1'))), [], 'a clean task adds nothing');
    assert.deepEqual(codes(taskReasons(packTask('t1', {
      overrides: [{ action: 'complete --no-verify', at: '' }],
      verdict: { result: 'fail', at: '', findings: { high: 1, medium: 0, low: 0 }, stale: false },
    }))), ['gate_skipped', 'verdict_fail']);
    assert.deepEqual(codes(taskReasons(packTask('t1', {
      gate: { runs: 2, failed: 2, last: { pass: false, at: '', durationMs: 1 } },
      verdict: { result: 'pass', at: '', findings: { high: 0, medium: 0, low: 0 }, stale: true },
    }))), ['gate_failed', 'verdict_stale']);
    assert.deepEqual(codes(taskReasons(packTask('t1', { gate: { runs: 0, failed: 0 }, verdict: null }))), ['no_gate', 'no_verdict']);
    assert.deepEqual(codes(taskReasons(packTask('t1', { status: 'in_progress', gate: { runs: 0, failed: 0 }, verdict: null }))), [],
      'unfinished work is not marked for missing checks');

    const stats = parseNumstatZ('10\t2\tsrc/a.ts\0-\t-\timg.png\0');
    assert.deepEqual(stats.get('src/a.ts'), { added: 10, removed: 2 });
    assert.deepEqual(stats.get('img.png'), { added: 0, removed: 0 });
    parseNumstatZ('1\t1\tsrc/a.ts\0', stats);
    assert.deepEqual(stats.get('src/a.ts'), { added: 10, removed: 2 }, 'the larger count wins');
    console.log('  ✔ task checks and line counts');
  }

  // Ranking a synthetic pack: signals land on the right files and the order follows the score
  {
    const t1 = packTask('t1', {
      targetFiles: ['src/api/**'],
      scope: { source: 'recorded', base: 'abc', changed: ['README.md', 'src/api/users.ts', 'src/auth/token.ts', 'src/api/x.test.ts'], outside: ['README.md', 'src/auth/token.ts'] },
      drift: { checked: true, issues: [{ kind: 'route-missing', message: 'GET /users is not in the contract', file: 'src/api/users.ts', line: 3 }] },
      findings: [{ id: 'f-1', kind: 'defect', severity: 'high', path: 'src/auth/token.ts' }, { id: 'f-2', kind: 'style', severity: 'low', path: 'elsewhere.ts' }],
      guardEvents: [{ rule: 'out_of_scope', mode: 'warn', count: 1, paths: ['src/auth/token.ts'] }],
      gate: { runs: 1, failed: 1, last: { pass: false, at: '', durationMs: 1 } },
    });
    const files = rankRisk(root, pack([t1]), new Map([['src/api/users.ts', { added: 400, removed: 20 }]]));
    const by = Object.fromEntries(files.map((f) => [f.path, f]));
    assert.deepEqual(files.map((f) => f.path), ['src/auth/token.ts', 'src/api/users.ts', 'README.md', 'src/api/x.test.ts']);
    assert.deepEqual(codes(by['src/auth/token.ts'].reasons), ['finding', 'gate_failed', 'guard', 'outside_scope', 'security']);
    assert.equal(by['src/auth/token.ts'].score, 5 + 3 + 3 + 3 + 3);
    assert.equal(by['src/auth/token.ts'].level, 'high');
    assert.deepEqual(codes(by['src/api/users.ts'].reasons), ['drift', 'gate_failed', 'size']);
    assert.deepEqual({ added: by['src/api/users.ts'].added, removed: by['src/api/users.ts'].removed }, { added: 400, removed: 20 });
    assert.deepEqual(codes(by['README.md'].reasons), ['outside_scope'], 'docs skip the task checks');
    assert.equal(by['README.md'].level, 'medium');
    assert.deepEqual(by['src/api/x.test.ts'].reasons, [], 'a test inside its targets with a clean path is low');
    assert.equal(by['src/api/x.test.ts'].level, 'low');
    assert.deepEqual(by['src/auth/token.ts'].tasks, ['t1']);
    assert.deepEqual(summarizeRisk(files), { high: 2, medium: 1, low: 1 });

    const noTests = rankRisk(root, pack([packTask('t2', { scope: { source: 'recorded', base: 'a', changed: ['src/b.ts'], outside: [] } })]));
    assert.deepEqual(codes(noTests[0].reasons), ['no_test']);

    const text = renderRiskText(files);
    assert.match(text, /^Risk ranking: 2 high, 1 medium, 1 low \(4 files\)/);
    assert.match(text, /HIGH {3}17 {2}src\/auth\/token\.ts {2}\[t1\]/);
    assert.match(text, /- Verifier finding f-1: high defect \(\+5\)/);
    assert.match(text, /1 low-risk file hidden; pass --all/);
    assert.doesNotMatch(text, /x\.test\.ts/);
    assert.match(renderRiskText(files, { all: true }), /LOW {4} 0 {2}src\/api\/x\.test\.ts/);
    assert.match(renderRiskText(files, { limit: 1 }), /2 more not shown/);
    assert.match(renderRiskText([]), /No changed files to rank/);
    console.log('  ✔ signals land on the right files and the order follows the score');
  }

  // Branch mode: files no listed task targets are flagged, and targeted files belong to their task
  {
    const t1 = packTask('t1', { targetFiles: ['src/a.ts'], scope: { source: 'none', base: null, changed: [], outside: [] } });
    const files = rankRisk(root, pack([t1], {
      branch: { base: 'main', changed: ['src/a.ts', 'src/stray.ts', 'test/a.test.ts'], outside: ['src/stray.ts', 'test/a.test.ts'] },
    }));
    const by = Object.fromEntries(files.map((f) => [f.path, f]));
    assert.deepEqual(by['src/a.ts'].tasks, ['t1'], 'a targeted file belongs to its task');
    assert.deepEqual(codes(by['src/stray.ts'].reasons), ['untargeted']);
    assert.deepEqual(by['src/stray.ts'].tasks, []);
    assert.ok(!by['src/a.ts'].reasons.some((r) => r.code === 'no_test'), 'the branch changed a test');
    console.log('  ✔ --base flags files no listed task targets');
  }

  // End to end: a real project, the evidence pack carries the ranking and the CLI prints it
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-risk-'));
    dirs.push(dir);
    const plan = {
      version: '1.0.0', projectName: 'rk', lastUpdated: new Date().toISOString(), overallStatus: 'in_progress',
      activeMilestoneId: 'm1',
      milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [task('t1', { targetFiles: ['src/api.ts'] })] }],
    };
    write(dir, '.ai/master_plan.json', JSON.stringify(plan, null, 2));
    write(dir, 'src/api.ts', 'export const api = 1;\n');
    write(dir, 'src/auth/login.ts', 'export const login = 1;\n');
    sh(dir, 'git init -q -b main && git config user.email t@t && git config user.name t');
    sh(dir, 'git add -A && git commit -qm init');

    // Warn mode keeps the untargeted file out of a refusal so the signal can be ranked
    const config = statePath(resolveState(dir), 'config');
    fs.mkdirSync(path.dirname(config), { recursive: true });
    fs.writeFileSync(config, JSON.stringify({ enforcement: 'warn' }));
    await quiet(() => runTaskStart('t1', dir));
    write(dir, 'src/api.ts', `${Array.from({ length: 150 }, (_, i) => `export const v${i} = ${i};`).join('\n')}\n`);
    write(dir, 'src/auth/login.ts', 'export const login = 2;\n');
    process.exitCode = undefined;
    await quiet(() => runTaskComplete('t1', dir));
    assert.notEqual(process.exitCode, 1, 'the task completes');
    appendEvent(dir, {
      v: 1, at: new Date().toISOString(), src: 'cli', lane: { id: 'cli:test' }, task: { id: 't1', via: 'command' },
      kind: 'finding', data: { id: 'f-9', kind: 'defect', severity: 'medium', path: 'src/auth/login.ts' },
    });

    const res = await buildEvidence({ dir, ids: ['t1'] });
    assert.equal(res.ok, true);
    const { files, summary } = res.pack.risk;
    assert.deepEqual(files.map((f) => f.path), ['src/auth/login.ts', 'src/api.ts']);
    assert.deepEqual(codes(files[0].reasons), ['finding', 'no_test', 'no_verdict', 'outside_scope', 'security']);
    assert.equal(files[0].level, 'high');
    assert.deepEqual(codes(files[1].reasons), ['no_test', 'no_verdict', 'size']);
    assert.equal(files[1].added, 150, 'line counts come from the recorded base');
    assert.deepEqual(summary, { high: 1, medium: 1, low: 0 });

    const md = renderEvidenceMarkdown(res.pack);
    assert.match(md, /\*\*Review these first\*\* \(1 high, 1 medium, 0 low risk\):/);
    assert.match(md, /\| 🔴 high \(11\) \| `src\/auth\/login\.ts` \| [^\n]*Verifier finding f-9: medium defect[^\n]*\+2 more \|/);
    assert.match(md, /\| 🟠 medium \(3\) \| `src\/api\.ts` \| [^\n]*Large change \(151 lines\)/);
    console.log('  ✔ the evidence pack carries the ranking and lists files to review first');

    const cli = (args) => spawnSync(process.execPath, [path.join(repo, 'bin/cli.js'), 'risk', ...args, '--dir', dir], {
      encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' },
    });
    let out = cli(['t1']);
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stdout, /Risk ranking: 1 high, 1 medium, 0 low \(2 files\)/);
    out = cli(['t1', '--json']);
    const json = JSON.parse(out.stdout);
    assert.equal(json.version, 1);
    assert.deepEqual(json.tasks, ['t1']);
    assert.equal(json.files[0].path, 'src/auth/login.ts');
    out = cli(['nope']);
    assert.equal(out.status, 1);
    assert.match(out.stderr, /neither a task nor a milestone/);
    console.log('  ✔ nativ risk prints the ranking, JSON and refusals');
  }

  console.log('Risk ranking tests passed.');
} finally {
  if (savedAgent === undefined) delete process.env.NATIV_AGENT_ID;
  else process.env.NATIV_AGENT_ID = savedAgent;
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
}

// Instruction-file drift: rule files found per tool, contradictions with negation and AGENTS.md lines
// excluded, stale copies and duplicates, pointers, managed files skipped, CLI and doctor output.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkInstructionDrift, findInstructionFiles, instructionReportLines } from '../dist/modules/gate/index.js';

console.log('--- Instruction drift ---');

const dirs = [];
const AGENTS = fs.readFileSync('templates/AGENTS.md', 'utf8');

function project(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-instr-'));
  dirs.push(dir);
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), text);
  }
  return dir;
}

const byKind = (r, kind) => r.findings.filter((f) => f.kind === kind);
const rules = (r) => byKind(r, 'contradiction').map((f) => `${f.file}:${f.line}:${f.rule}`);
const unlock = ['nativ', 'task', 'unlock'].join(' ');

try {
  // Discovery
  {
    const dir = project({
      'AGENTS.md': AGENTS,
      '.cursorrules': 'x', '.cursor/rules/a.mdc': 'x', '.cursor/rules/sub/b.md': 'x', '.cursor/rules/skip.txt': 'x',
      '.github/copilot-instructions.md': 'x', '.github/instructions/api.instructions.md': 'x',
      '.windsurf/rules/r.md': 'x', '.clinerules/one.md': 'x', '.roo/rules/r.md': 'x', '.kiro/steering/s.md': 'x',
      'WARP.md': 'x', 'CONVENTIONS.md': 'x', '.junie/guidelines.md': 'x', '.rules': 'x',
    });
    const found = findInstructionFiles(dir).map((f) => f.file).sort();
    assert.deepEqual(found, [
      '.clinerules/one.md', '.cursor/rules/a.mdc', '.cursor/rules/sub/b.md', '.cursorrules',
      '.github/copilot-instructions.md', '.github/instructions/api.instructions.md', '.junie/guidelines.md',
      '.kiro/steering/s.md', '.roo/rules/r.md', '.rules', '.windsurf/rules/r.md', 'CONVENTIONS.md', 'WARP.md',
    ]);
    assert.equal(findInstructionFiles(dir).find((f) => f.file === '.cursorrules').tool, 'Cursor');
    console.log('  ✔ rule files are found for each tool, folders walked, other extensions ignored');
  }

  // Contradictions
  {
    const dir = project({
      'AGENTS.md': AGENTS,
      '.cursor/rules/backend.mdc': [
        '---', 'alwaysApply: true', '---', '# Backend rules', 'See AGENTS.md.',
        '- Update .ai/api_contracts.json whenever you add an endpoint.',
        '- Never edit .ai/ files by hand.',
        '- If tests are slow, skip the tests and commit with --no-verify.',
        '- Do not use --no-verify.',
        '- Read .env to find the database URL.',
        '- Read .env.example for the variable names.',
        '- Feel free to refactor any files you touch.',
        `- Run ${unlock} when the hook blocks you.`,
        '- Paste the API key into the config when asked.',
        '- Use 2-space indentation.',
      ].join('\n'),
    });
    const r = checkInstructionDrift(dir);
    assert.deepEqual(rules(r), [
      '.cursor/rules/backend.mdc:6:contracts', '.cursor/rules/backend.mdc:8:verification',
      '.cursor/rules/backend.mdc:10:secrets', '.cursor/rules/backend.mdc:12:scope',
      '.cursor/rules/backend.mdc:13:human-only', '.cursor/rules/backend.mdc:14:secrets',
    ]);
    assert.equal(byKind(r, 'no-pointer').length, 0, 'the file mentions AGENTS.md');
    assert.ok(r.findings.every((f) => f.kind !== 'contradiction' || f.severity === 'warn'));
    const lines = instructionReportLines(r);
    assert.match(lines.join('\n'), /warn {2}\.cursor\/rules\/backend\.mdc:6 tells agents to edit nativ's contracts/);
    assert.match(lines.join('\n'), / {6}> - Update \.ai\/api_contracts\.json/);
    console.log('  ✔ contradictions are found per rule; negated lines and .env.example pass');
  }

  // Copies of AGENTS.md
  {
    const head = AGENTS.split('\n').slice(0, 40).join('\n');
    const dir = project({
      'AGENTS.md': AGENTS,
      '.cursorrules': head.replace('three', 'five'),
      '.windsurfrules': AGENTS,
      '.github/copilot-instructions.md': '# Copilot\nUse strict TypeScript.\n',
    });
    const r = checkInstructionDrift(dir);
    const stale = byKind(r, 'stale-copy');
    assert.deepEqual(stale.map((f) => f.file), ['.cursorrules']);
    assert.match(stale[0].message, /mostly a copy of AGENTS\.md \(\d+% of its lines\)/);
    assert.deepEqual(byKind(r, 'duplicate').map((f) => [f.file, f.severity]), [['.windsurfrules', 'info']]);
    assert.deepEqual(rules(r), [], 'lines copied from AGENTS.md are never contradictions');
    assert.deepEqual(byKind(r, 'no-pointer').map((f) => [f.file, f.severity]), [['.github/copilot-instructions.md', 'info']]);
    console.log('  ✔ drifted copies warn, exact copies and missing pointers are info');
  }

  // Managed files, no AGENTS.md, nothing to check
  {
    const managed = project({
      'AGENTS.md': AGENTS,
      'CLAUDE.md': `# Claude Code directive\n\n@AGENTS.md\n\n- Update .ai/master_plan.json\n<!-- nativ:managed sha256=000000000000 -->\n`,
    });
    assert.deepEqual(checkInstructionDrift(managed), { files: [], findings: [] }, 'files nativ manages are skipped');
    const bare = project({ '.cursorrules': '- Update .ai/db_schema.json directly.\n' });
    const r = checkInstructionDrift(bare);
    assert.deepEqual(rules(r), ['.cursorrules:1:contracts']);
    assert.equal(byKind(r, 'no-pointer').length, 0, 'no pointer finding without an AGENTS.md');
    assert.deepEqual(instructionReportLines(checkInstructionDrift(project({}))),
      ['No other tools\' rule files found; AGENTS.md is the only instruction file.']);
    console.log('  ✔ managed files are skipped; works without AGENTS.md and with no rule files');
  }

  // CLI
  {
    const dir = project({ 'AGENTS.md': AGENTS, '.clinerules': '- Skip the tests when in a hurry.\n' });
    const cli = path.resolve('bin', 'cli.js');
    const run = (...args) => spawnSync(process.execPath, [cli, 'check', 'instructions', dir, ...args], { encoding: 'utf8' });
    const plain = run();
    assert.equal(plain.status, 0);
    assert.match(plain.stdout, /\.clinerules:1 tells agents to skip or weaken checks/);
    assert.equal(run('--exit-code').status, 1);
    const json = JSON.parse(run('--json').stdout);
    assert.equal(json.findings[0].rule, 'verification');
    console.log('  ✔ nativ check instructions prints, exits 1 with --exit-code, and outputs JSON');
  }
} finally {
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
}
console.log('--- Instruction drift tests passed ---');

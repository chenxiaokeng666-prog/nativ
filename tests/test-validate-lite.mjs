import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initProject } from '../src/tools/init.ts';
import { validateContracts } from '../src/tools/validate.ts';
import { collectChecks } from '../src/tools/doctor.ts';
import { runParts } from '../src/commands/parts.ts';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-vl-home-'));
process.env.HOME = home;
process.env.USERPROFILE = home;
process.env.NATIV_HEADLESS = '1';
const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-vl-'));
const opts = { detectBinary: () => false };
const doctorOpts = { hasBinary: () => false };
const log = console.log;
console.log = () => {};

const contractProblems = (checks) =>
  checks.filter((c) => c.status !== 'ok' && /contract|role-guides|db_schema|api_contracts/i.test(c.id + c.message));

// Lite: validate is clean and doctor reports no contract or guide problems.
const lite = fresh();
assert.equal(initProject(lite, { ...opts, lite: true, legacyState: true }).failed, false);
const liteRun = validateContracts(lite);
assert.equal(liteRun.failed, false, liteRun.lines.join('\n'));
assert.equal(liteRun.lines.some((l) => /Missing/.test(l)), false);
assert.deepEqual(contractProblems(await collectChecks(lite, doctorOpts)), []);

// Full: a missing contract is still an error.
const full = fresh();
assert.equal(initProject(full, { ...opts, legacyState: true }).failed, false);
assert.equal(validateContracts(full).failed, false);
fs.rmSync(path.join(full, '.ai', 'db_schema.json'));
const missing = validateContracts(full);
assert.equal(missing.failed, true);
assert.ok(missing.lines.some((l) => /Missing: .*db_schema\.json/.test(l)));

// Full: a broken contract is still an error.
fs.writeFileSync(path.join(full, '.ai', 'api_contracts.json'), '{ nope');
const broken = validateContracts(full);
assert.equal(broken.failed, true);
assert.ok(broken.lines.some((l) => /Malformed JSON/.test(l)));

// Lite then parts on contracts: the checks come back.
const up = fresh();
initProject(up, { ...opts, lite: true, legacyState: true });
runParts('on', 'contracts', up);
fs.rmSync(path.join(up, '.ai', 'db_schema.json'));
const back = validateContracts(up);
assert.equal(back.failed, true);
assert.ok(back.lines.some((l) => /Missing: .*db_schema\.json/.test(l)));
assert.equal(back.lines.some((l) => /Missing: .*subagents/.test(l)), false);

// Only contracts on: validate passes and doctor shows no role-guide problem.
const only = fresh();
initProject(only, { ...opts, lite: true, legacyState: true });
runParts('on', 'contracts', only);
const onlyRun = validateContracts(only);
assert.equal(onlyRun.failed, false, onlyRun.lines.join('\n'));
assert.equal(onlyRun.lines.some((l) => /Missing/.test(l)), false);
const guideProblems = (checks) => checks.filter((c) => c.status !== 'ok' && /role-guides/.test(c.id));
assert.deepEqual(guideProblems(await collectChecks(only, doctorOpts)), []);

// Then roles on: the guide checks come back.
runParts('on', 'roles', only);
assert.equal(validateContracts(only).failed, false);
fs.rmSync(path.join(only, '.ai', 'subagents', 'architect.md'));
const guides = validateContracts(only);
assert.equal(guides.failed, true);
assert.ok(guides.lines.some((l) => /Missing: .*architect\.md/.test(l)));

// Roles on again restores the guide; all six are present and a second run overwrites nothing.
runParts('on', 'roles', only);
for (const g of ['architect', 'documenter', 'database', 'backend', 'frontend', 'qa-tester']) {
  assert.ok(fs.existsSync(path.join(only, '.ai', 'subagents', `${g}.md`)), `${g}.md shipped`);
}
fs.writeFileSync(path.join(only, '.ai', 'subagents', 'backend.md'), 'mine');
runParts('on', 'roles', only);
assert.equal(fs.readFileSync(path.join(only, '.ai', 'subagents', 'backend.md'), 'utf8'), 'mine');

// Full: deleting one core guide, then all four, fails validate.
const guideFile = (g) => path.join(full2, '.ai', 'subagents', `${g}.md`);
const full2 = fresh();
assert.equal(initProject(full2, { ...opts, legacyState: true }).failed, false);
assert.equal(validateContracts(full2).failed, false);
fs.rmSync(guideFile('backend'));
const noBackend = validateContracts(full2);
assert.equal(noBackend.failed, true);
assert.ok(noBackend.lines.some((l) => /Missing: .*backend\.md/.test(l)));
for (const g of ['database', 'frontend', 'qa-tester']) fs.rmSync(guideFile(g));
assert.equal(validateContracts(full2).failed, true);

// Then design on: the ui_specs check comes back.
const ui = path.join(only, '.ai', 'ui_specs.md');
assert.equal(validateContracts(only).lines.some((l) => /ui_specs/.test(l)), false);
runParts('on', 'design', only);
assert.ok(validateContracts(only).lines.some((l) => /ui_specs/.test(l)));
fs.rmSync(ui);
assert.ok(validateContracts(only).lines.some((l) => /Missing: .*ui_specs/.test(l)));

console.log = log;
console.log('test-validate-lite: ok');

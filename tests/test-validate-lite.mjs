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
assert.equal(initProject(lite, { ...opts, lite: true }).failed, false);
const liteRun = validateContracts(lite);
assert.equal(liteRun.failed, false, liteRun.lines.join('\n'));
assert.equal(liteRun.lines.some((l) => /Missing/.test(l)), false);
assert.deepEqual(contractProblems(await collectChecks(lite, doctorOpts)), []);

// Full: a missing contract is still an error.
const full = fresh();
assert.equal(initProject(full, opts).failed, false);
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
initProject(up, { ...opts, lite: true });
runParts('on', 'contracts', up);
fs.rmSync(path.join(up, '.ai', 'db_schema.json'));
const back = validateContracts(up);
assert.equal(back.failed, true);
assert.ok(back.lines.some((l) => /Missing: .*db_schema\.json/.test(l)));
assert.equal(back.lines.some((l) => /Missing: .*subagents/.test(l)), false);

// Only contracts on: validate passes and doctor shows no role-guide problem.
const only = fresh();
initProject(only, { ...opts, lite: true });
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

// Then design on: the ui_specs check comes back.
const ui = path.join(only, '.ai', 'ui_specs.md');
assert.equal(validateContracts(only).lines.some((l) => /ui_specs/.test(l)), false);
runParts('on', 'design', only);
assert.ok(validateContracts(only).lines.some((l) => /ui_specs/.test(l)));
fs.rmSync(ui);
assert.ok(validateContracts(only).lines.some((l) => /Missing: .*ui_specs/.test(l)));

console.log = log;
console.log('test-validate-lite: ok');

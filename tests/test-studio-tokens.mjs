import assert from 'node:assert/strict';
import { tokensBaseCss } from '../src/server/studio-ui/styles/tokens-base.ts';
import { fontsCss } from '../src/server/studio-ui/styles/fonts.ts';
import { LINE_ICONS, LINE_ICON_WIDTHS } from '../src/server/studio-ui/shell/line-icons.ts';
import { createStudio, run } from './helpers/studio-harness.mjs';

// Run with `npx tsx tests/test-studio-tokens.mjs`.
console.log('--- Studio canvas tokens, fonts, line icons, plain names ---');

const dark = /:root\[data-theme="dark"\]\s*\{([^}]*)\}/.exec(tokensBaseCss)[1];
const light = /:root\s*\{([\s\S]*?)\n\}/.exec(tokensBaseCss)[1];
for (const [k, d, l] of [['--wire', '#5a5a62', '#8f8f99'], ['--ok-line', '#1f5133', '#a9d8b9'],
  ['--bad-line', '#4a2020', '#f0c4c4'], ['--bad-line-strong', '#7f2a2a', '#d98a8a']]) {
  assert.match(dark, new RegExp(`${k}:\\s*${d}`), `dark ${k}`);
  assert.match(light, new RegExp(`${k}:\\s*${l}`), `light ${k}`);
}
for (const [k, v] of Object.entries({ '--bg': '#0f0f0f', '--surface-0': '#141414', '--surface': '#1a1a1a',
  '--surface-2': '#242424', '--line': '#303030', '--line-2': '#3d3d3d' })) {
  assert.match(dark, new RegExp(`${k}:\\s*${v}`), `dark ${k}`);
}
assert.match(light, /--r-tile: 16px/);
assert.match(light, /--r-btn-lg: 10px/);
assert.match(light, /--font: "Inter", system-ui/);
assert.match(light, /--mono: "JetBrains Mono", ui-monospace/);
console.log('ok tokens');

const faces = fontsCss.match(/@font-face[^}]*}/g);
assert.equal(faces.length, 2);
for (const face of faces) {
  assert.match(face, /font-weight: \d+ \d+/, 'weight range');
  assert.match(face, /font-display: swap/);
  assert.match(face, /url\("\/fonts\/(inter|jetbrains-mono)-latin-variable\.woff2"\)/);
}
assert.ok(!/https?:|data:/.test(fontsCss), 'same origin only');
console.log('ok fonts');

const ctx = createStudio();
const ev = (code) => run(ctx, code);
const iconNames = Object.keys(LINE_ICONS);
assert.equal(iconNames.length, 13);
for (const n of iconNames) {
  const svg = ev(`Studio.ui.line(${JSON.stringify(n)}, 18)`);
  assert.match(svg, /viewBox="0 0 24 24"/);
  assert.match(svg, /aria-hidden="true"/);
  assert.ok(svg.includes(LINE_ICONS[n]), `${n} path`);
  if (n === 'play') continue;
  const width = LINE_ICON_WIDTHS[n] || 1.8;
  assert.match(svg, new RegExp(`stroke-width="${width}"`), `${n} width`);
  assert.doesNotMatch(svg, /stroke-linecap|stroke-linejoin/, `${n} sets no cap or join`);
}
assert.equal(ev("Studio.ui.line('nope')"), '');
console.log('ok icons');

assert.equal(ev("Studio.names.role('worker')"), 'Worker');
assert.equal(ev("Studio.names.role('verifier')"), 'Verifier');
assert.equal(ev("Studio.names.role('pm')"), 'Project manager');
for (const r of ['worker', 'verifier', 'pm', 'architect', 'explorer', 'researcher', 'documenter']) {
  assert.ok(ev(`Studio.names.roleJob('${r}')`).length > 10, r);
}
assert.equal(ev("Studio.names.model('claude-sonnet-5-5')"), 'sonnet-5-5');
assert.equal(ev("Studio.names.provider('anthropic')"), 'Claude');
assert.equal(ev("Studio.names.provider('claude')"), 'Claude');
assert.equal(ev("Studio.names.provider('openai')"), 'OpenAI');
assert.equal(ev("Studio.names.effort('medium')"), 'effort med');
assert.equal(ev("Studio.names.effort('med')"), 'effort med');
assert.equal(ev("Studio.names.avatar('verifier')"), 'V');
assert.equal(ev("Studio.names.tint('claude-sonnet-5-5').color"), 'var(--run)');
assert.equal(ev("Studio.names.tint('openai').color"), 'var(--warn)');
assert.equal(ev("Studio.names.tint('gemini').color"), 'var(--violet)');
assert.equal(ev("Studio.names.tint('antigravity').color"), 'var(--ok)');
assert.equal(ev("Studio.names.role('triage')"), 'Triage');
assert.equal(ev("Studio.names.role('backend')"), 'Backend worker');
assert.equal(ev("Studio.names.role('nativ:qa-tester')"), 'QA worker');
const { ROLES } = await import('../src/core/settings/schema.ts');
const nativRoles = ['architect', 'worker', 'verifier', 'explorer', 'backend', 'frontend', 'database',
  'db-migration', 'devops-agent', 'flutter-developer', 'qa-tester', 'security-auditor', 'documenter',
  'researcher', 'main'];
for (const r of [...ROLES, ...nativRoles]) {
  assert.notEqual(ev(`Studio.names.role('${r}')`), 'unknown', `role ${r}`);
  assert.notEqual(ev(`Studio.names.roleJob('${r}')`), 'unknown', `job ${r}`);
}
for (const call of ['role', 'roleJob', 'model', 'provider', 'effort']) {
  assert.equal(ev(`Studio.names.${call}('zzz')`), call === 'model' ? 'zzz' : 'unknown', call);
  assert.equal(ev(`Studio.names.${call}(null)`), 'unknown', `${call} null`);
}
assert.equal(ev("Studio.names.tint('zzz').color"), 'var(--fg-3)');
assert.equal(ev("Studio.names.tint('zzz').bg"), 'var(--surface-2)');
console.log('ok names');

assert.equal(ev('Studio.fmt.pct(0.6666666666666666)'), '67%');
assert.equal(ev('Studio.fmt.pct(null)'), '-');
assert.equal(ev('Studio.fmt.money(1044.4)'), '$1,044');
assert.equal(ev('Studio.fmt.money(99.5)'), '$99.50');
assert.equal(ev('Studio.fmt.money(null)'), '-');
assert.equal(ev("Studio.fmt.weekday('2026-12-03')"), 'Thursday');
assert.equal(ev("Studio.fmt.weekday('nope')"), '-');
console.log('ok fmt');

// Weekday must hold in other time zones: the zone is switched in this process, then re-checked.
const savedZone = process.env.TZ;
for (const zone of ["Pacific/Kiritimati", "Pacific/Pago_Pago", "UTC"]) {
  process.env.TZ = zone;
  const days = ev("Studio.fmt.weekday('2026-12-03') + '|' + Studio.fmt.weekday('2026-12-06')");
  assert.equal(days, "Thursday|Sunday", `weekday in ${zone}`);
}
if (savedZone === undefined) delete process.env.TZ; else process.env.TZ = savedZone;
console.log("ok weekday in three time zones");

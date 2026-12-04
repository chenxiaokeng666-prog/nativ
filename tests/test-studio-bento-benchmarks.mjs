import fs from 'node:fs';
import assert from 'node:assert/strict';

// Run with `npx tsx tests/test-studio-bento-benchmarks.mjs`.
console.log('--- Studio Benchmarks screen in plain words ---');
const P = 'src/server/studio-ui/pages/benchmarks/';
const sum = fs.readFileSync(P + 'summary.ts', 'utf8');
const script = fs.readFileSync(P + 'script.ts', 'utf8');
const css = fs.readFileSync(P + 'styles.ts', 'utf8');

assert.match(sum, /\/api\/pipeline\/benchmarks\/summary\?by=/);
assert.match(sum, /On track.*Worth a look.*Not enough data/s);
assert.match(sum, /Studio\.tiles\.stat/);
assert.match(sum, /Studio\.tiles\.progress/);
assert.match(sum, /By model.*By role/s);
console.log('ok verdict cards and toggle use the shared tiles');

assert.match(sum, /value: m\.verdict === 'Not enough data' \? null/, 'no number below minimum');
assert.match(sum, /Not enough data<\/span>/, 'row below minimum');
assert.ok(!/\$0/.test(sum), 'never $0');
console.log('ok not enough data shows below the minimum');

assert.match(sum, /bsum-notrec" style="opacity:\.7"/);
assert.match(sum, /It never counts toward a model/);
assert.match(sum, /First-try rate by milestone/);
assert.match(sum, /Open model settings/);
assert.match(css, /\.bsum-trend/);
console.log('ok muted not recorded row, trend, suggestion');

assert.match(script, /Benchmarks', 'Is the team getting better\?/);
assert.match(script, /onShow: function \(\) \{ loadSummary/);
assert.match(script, /'bsum-by'/);
console.log('ok page wires summary into the benchmarks screen');

for (const id of ['firstTryRate', 'fixAttempts', 'minutesToVerified', 'scopeViolations']) {
  assert.match(sum, new RegExp(id + ": "), id + ' has a plain label');
}
for (const label of ['of tasks passed their check on the first try', 'fix attempts per task',
  'minutes from start to verified', "edits outside a task's files"]) {
  assert.ok(sum.includes(label), label);
}
assert.ok(!/firstTry:/.test(sum), 'no stale id');
console.log('ok every measure id has a plain label');

// Render the summary with a fixture shaped like the real route output.
const vm = (await import('node:vm')).default;
const { summaryScript } = await import('../src/server/studio-ui/pages/benchmarks/summary.ts');
const body = {
  ok: true,
  measures: [
    { id: 'firstTryRate', value: 0.72, target: 0.8, last: 0.81, verdict: 'Worth a look' },
    { id: 'fixAttempts', value: 1.5, target: 2, last: 1, verdict: 'On track' },
    { id: 'minutesToVerified', value: 12.6, target: 20, last: 15, verdict: 'On track' },
    { id: 'scopeViolations', value: null, target: 1, last: null, verdict: 'Not enough data' },
  ],
  rows: [{ label: 'claude haiku-5-5', passed: 5, total: 5, rate: 1 },
    { label: 'codex gpt', passed: 0, total: 0, rate: null }],
  notRecorded: 28,
  trend: [{ milestoneId: 'm1', rate: 0.5 }],
  suggestion: 'Try a stronger model for the worker role.',
};
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const Studio = {
  tiles: {
    stat: (p) => `<div class="stat">${esc(p.label)} ${p.value == null ? '-' : esc(p.value)} ${esc(p.hint)}</div>`,
    progress: (p) => `<div class="prog">${esc(p.label)} ${p.done} of ${p.total}</div>`,
  },
  repaint: () => {},
};
const ctx = vm.createContext({ Studio, esc, api: () => Promise.resolve(body) });
vm.runInContext(summaryScript + '\nthis.view = benchSummary; this.load = loadSummary;', ctx);
await ctx.load();
const html = ctx.view();
for (const t of ['of tasks passed their check on the first try', 'fix attempts per task',
  'minutes from start to verified', "edits outside a task&#39;s files".replace('&#39;', "'")]) {
  assert.ok(html.includes(t), t);
}
assert.ok(html.includes('72%') && html.includes('13 ') && !html.includes('12.6'), 'formatted values');
assert.ok(html.includes('Not enough data'));
assert.ok(html.includes('Not recorded') && html.includes('28'));
assert.ok(html.includes('Try a stronger model') && html.includes('Open model settings'));
for (const id of ['firstTryRate', 'fixAttempts', 'minutesToVerified', 'scopeViolations']) {
  assert.ok(!html.includes(id), 'raw id ' + id);
}
console.log('ok rendered summary shows plain words');

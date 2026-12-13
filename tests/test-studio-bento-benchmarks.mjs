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
assert.match(sum, /Studio\.tiles\.barRows/);
assert.match(sum, /Studio\.tiles\.trend/);
assert.match(sum, /By model.*By role/s);
console.log('ok verdict cards and toggle use the shared tiles');

assert.match(sum, /Not enough data/, 'wording below minimum');
assert.match(sum, /checked tasks so far/);
assert.ok(!/\$0/.test(sum), 'never $0');
console.log('ok not enough data shows below the minimum');

assert.match(sum, /It never counts toward a model/);
assert.match(sum, /First-try rate by milestone/);
assert.match(sum, /Open model settings/);
assert.match(css, /\.bench-grid/);
assert.ok(!/bsum-bar|bsum-trend/.test(css + sum), 'trend is a line, not bars');
console.log('ok muted not recorded row, trend, suggestion');

assert.match(sum, /Is the team getting better\?/);
assert.match(script, /onShow: function \(\) \{ loadSummary/);
assert.match(script, /'bsum-by'/);
assert.doesNotMatch(script, /title: 'Speed/, 'no fold title');
console.log('ok page wires summary into the benchmarks screen');

for (const id of ['firstTryRate', 'fixAttempts', 'minutesToVerified', 'scopeViolations']) {
  assert.match(sum, new RegExp(id + ": "), id + ' has a plain label');
}
for (const label of ['of tasks passed their check on the first try', 'fix attempts per task, on average',
  'from task start to verified', 'time an agent wrote outside its files']) {
  assert.ok(sum.includes(label), label);
}
assert.ok(!/firstTry:/.test(sum), 'no stale id');
console.log('ok every measure id has a plain label');

assert.match(sum, /data-fact="first-try"/);
assert.match(sum, /data-fact="milestone"/);
assert.match(sum, /Studio\.names\.provider/);
assert.match(sum, /The trend starts after two finished milestones\./);
assert.match(css, /max-width: 1599px/);
assert.doesNotMatch(script, /Studio\.ui\.fold/, 'no fold on Benchmarks');
assert.ok(!script.includes('Speed tests'), 'no Speed tests section');
assert.ok(!/\bbtn primary\b/.test(script), 'old buttons gone');
console.log('ok canvas facts, names helpers, two columns, no folds');

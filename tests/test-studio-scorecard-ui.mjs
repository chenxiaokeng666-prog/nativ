import assert from 'node:assert/strict';
import { scorecardPage } from '../src/server/studio-ui/pages/scorecard/index.ts';
import { pages } from '../src/server/studio-ui/pages/index.ts';

const js = scorecardPage.script;
for (const [n, t] of [['script', js], ['css', scorecardPage.css]]) {
  assert.ok(!t.includes('`') && !t.includes('${'), n + ' has no backtick or dollar-brace');
  assert.ok(!/[–—]/.test(t), n + ' has no dashes');
}
assert.equal(scorecardPage.group, 'system');
const ids = pages.map((p) => p.id);
assert.equal(ids.indexOf('scorecard'), ids.indexOf('benchmarks') + 1, 'after Benchmarks');

const registered = {};
let apiCalls = [];
const Studio = {
  ui: { esc: (v) => String(v ?? ''), skeleton: () => 'SKELETON' },
  fmt: { full: (t) => 'T' + t },
  api: (p) => { apiCalls.push(p); return new Promise(() => {}); },
  repaint() {},
  registerPage: (id, def) => { registered[id] = def; },
};
new Function('Studio', js)(Studio);
const page = registered.scorecard;
assert.ok(page && typeof page.render === 'function', 'page registered');
assert.deepEqual(page.deps, ['activity']);
assert.equal(typeof Studio.scorecardSummary, 'function', 'summary exported');

const group = {
  key: { role: 'backend', model: 'sonnet' }, tasks: 5, fewTasks: true,
  firstTry: { passed: 4, of: 5, percent: null }, gate: 1, flake: 0, noCheck: 0,
  violations: { tasksWithAny: 1, byRule: { scope: 2 } }, tokens: { fresh: 1200, cacheRead: 3400 },
  costUsd: null, findings: { high: 1, medium: 0, low: 2 }, fixes: 1, shapePer100Lines: null,
  decisions: { made: 6, undone: 1 },
};
const line = Studio.scorecardSummary(group);
assert.ok(line.includes('4 of 5 first try') && !line.includes('%'), line);
assert.ok(line.startsWith('backend: '), line);
assert.ok(Studio.scorecardSummary({ ...group, firstTry: { passed: 8, of: 10, percent: 80 } }).includes('(80%)'));

// First render is the loading state and starts one fetch.
const ctx = { model: { milestones: [{ id: 'm1' }], tasks: [] } };
assert.ok(page.render(ctx).includes('SKELETON'), 'loading state');
assert.ok(apiCalls[0].startsWith('/api/pipeline/scorecard?by=both'), apiCalls[0]);
assert.ok(page.render(ctx).includes('Scorecard'), 'header');
assert.ok(js.includes('No checked tasks yet') && js.includes('data-act="sc-retry"'), 'empty and error');
assert.ok(js.includes('few tasks') && js.includes('Not measured:'), 'marks and note');
assert.ok(js.includes('/api/pipeline/scorecard/task?id=') && js.includes('REFRESH_MS = 2000'));
assert.ok(js.includes('sc-not-recorded') && js.includes('It never counts toward a model.'));
assert.ok(js.includes('!nr || !nr.count'), 'empty bucket renders no row');
console.log('scorecard ui ok');

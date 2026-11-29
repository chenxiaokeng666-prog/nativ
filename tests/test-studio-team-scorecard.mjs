import assert from 'node:assert/strict';
import { teamPage } from '../src/server/studio-ui/pages/team/index.ts';

console.log('--- Starting Studio Team scorecard columns verification ---');

const js = teamPage.script;
assert.ok(!js.includes('`') && !js.includes('${'), 'script has no backtick or dollar-brace');

const group = (role, passed, of, percent, findings) => ({
  key: { role }, firstTry: { passed, of, percent }, findings,
});
const body = { scorecard: { groups: [
  group('backend', 4, 5, null, { high: 1, medium: 0, low: 2 }),
  group('frontend', 8, 10, 80, { high: 0, medium: 0, low: 0 }),
] } };

const registered = {};
const calls = [];
let repaints = 0;
const Studio = {
  ui: { esc: (v) => String(v ?? ''), when: () => 'now' },
  fmt: { dur: String, money: String },
  agentInfo: (a) => ({ label: a }),
  status: { bucket: () => 'done' },
  api: (p) => { calls.push(p); return Promise.resolve(body); },
  repaint: () => { repaints += 1; },
  registerPage: (id, def) => { registered[id] = def; },
};
new Function('Studio', js)(Studio);
const page = registered.team;

const task = (id, agent) => ({ id, title: id, status: 'completed', agent });
const ctx = { model: { tasks: [task('b1', 'backend'), task('f1', 'frontend'), task('q1', 'qa')] } };

const before = page.render(ctx);
assert.ok(!before.includes('>First try<'), 'columns wait for data');
assert.equal(calls.length, 1);
assert.equal(calls[0], '/api/pipeline/scorecard?by=role');
assert.ok(!before.includes('href="#scorecard"'), 'no links before data');

await new Promise((r) => setTimeout(r, 0));
assert.equal(repaints, 1, 'repaint after data');
const html = page.render(ctx);
assert.equal(calls.length, 1, 'one fetch only');
const rowOf = (agent) => {
  const start = html.indexOf('<tr data-agent="' + agent + '"');
  return html.slice(start, html.indexOf('</tr>', start));
};
const be = rowOf('backend');
assert.ok(html.includes('>First try<') && html.includes('>Findings<'), 'headers');
assert.ok(be.includes('>4 of 5</a>') && !be.includes('5 (') , 'count without percent');
assert.ok(be.includes('>3</a>'), 'findings count');
assert.ok(rowOf('frontend').includes('>8 of 10 (80%)</a>'), 'percent when marked');
assert.ok(!rowOf('qa').includes('href='), 'role without a group has no link');
console.log('team scorecard columns ok');

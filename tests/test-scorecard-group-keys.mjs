import assert from 'node:assert/strict';
import { groupKey, Groups } from '../dist/core/scorecard/groups.js';
import { renderScorecard } from '../dist/commands/scorecard-render.js';
import { scorecardPage } from '../dist/server/studio-ui/pages/scorecard/index.js';

// Keys keep null; absent means not grouped by it
assert.deepEqual(groupKey('both', null, null), { role: null, model: null });
assert.deepEqual(groupKey('role', null, null), { role: null });
assert.deepEqual(groupKey('model', null, null), { model: null });
assert.ok(!('model' in groupKey('role', 'a', 'b')));

// A null never collides with a real name
const g = new Groups('both');
const all = [g.get(null, null), g.get('unknown', 'unknown model'), g.get('null', 'null'),
  g.get(null, 'unknown model'), g.get('unknown', null)];
assert.equal(new Set(all).size, 5);
assert.equal(g.get(null, null), all[0]);
assert.equal(g.all().length, 5);

const mk = (key) => ({ ...g.get('x', 'y'), key });
const sc = (...groups) => ({ by: 'both', groups, notRecorded: { count: 0 }, unattributedViolations: 0,
  limits: { hitsByDay: [] }, notMeasured: [] });
const text = (key) => renderScorecard(sc(mk(key)));
assert.match(text({ role: 'worker', model: null }), /worker \/ model not recorded: /);
assert.match(text({ role: null, model: 'sonnet' }), /role not recorded \/ sonnet: /);
assert.match(text({ role: null }), /^role not recorded: /m);
assert.doesNotMatch(text({ role: 'worker' }), /model/);
assert.doesNotMatch(text({ model: 'sonnet' }), /role/);
assert.match(text({ model: null }), /^model not recorded: /m);

// Studio page
const Studio = {
  ui: { esc: String, skeleton: () => '' }, fmt: {}, api: () => new Promise(() => {}),
  repaint() {}, registerPage() {},
};
new Function('Studio', scorecardPage.script)(Studio);
const label = Studio.scorecardGroupLabel;
assert.equal(label({ key: { role: 'w', model: null } }), 'w / model not recorded');
assert.equal(label({ key: { role: null, model: 'm' } }), 'role not recorded / m');
assert.equal(label({ key: { role: 'w' } }), 'w');
assert.equal(label({ key: { model: null } }), 'model not recorded');
assert.equal(label({ key: { role: null } }), 'role not recorded');
assert.ok(!label({ key: { role: 'w' } }).includes('model'));
console.log('scorecard group keys ok');

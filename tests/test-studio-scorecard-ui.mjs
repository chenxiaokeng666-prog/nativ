import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pages } from '../src/server/studio-ui/pages/index.ts';
import { commandsScript } from '../src/server/studio-ui/shell/commands.ts';
import { routerScript } from '../src/server/studio-ui/shell/router.ts';

// The Scorecard page is gone: pin the removal, the redirect and the named commands.
const P = 'src/server/studio-ui/pages/';
const ids = pages.map((p) => p.id);
assert.ok(!ids.includes('scorecard'), 'no scorecard page registered');
assert.ok(ids.includes('models') && ids.includes('benchmarks'), 'neighbours stay');
assert.equal(ids.indexOf('benchmarks') + 1, ids.indexOf('models'), 'Models still follows Benchmarks');
assert.ok(!pages.some((p) => p.label === 'Scorecard'), 'no page labelled Scorecard');
for (const f of ['index.ts', 'script.ts', 'styles.ts']) {
  assert.ok(!fs.existsSync(P + 'scorecard/' + f), 'scorecard/' + f + ' is deleted');
}
assert.ok(!fs.existsSync(P + 'scorecard'), 'scorecard folder is gone');
for (const page of pages) {
  assert.ok(!page.script.includes('Studio.scorecardSummary'), page.id + ' has no scorecard summary');
  assert.ok(!page.script.includes('/api/pipeline/scorecard?by='), page.id + ' does not fetch the scorecard');
  assert.ok(!page.script.includes('data-act="sc-by"'), page.id + ' has no scorecard chips');
}
assert.ok(routerScript.includes("scorecard: 'benchmarks'"), '#scorecard opens Benchmarks');
for (const name of ['nativ scorecard', 'nativ scorecard --by role']) {
  assert.ok(commandsScript.includes("'" + name + "'"), 'Ctrl K lists ' + name);
}
assert.ok(commandsScript.includes('named: true'), 'named commands are marked');
assert.ok(commandsScript.includes('Copied. Run it in your terminal.'), 'Enter copies the command');
assert.ok(!commandsScript.includes('Studio.go(\'scorecard\')'), 'no command opens the page');
const bench = pages.find((p) => p.id === 'benchmarks');
assert.ok(!bench.script.includes('sc-retry') && !bench.css.includes('.sc-chip'), 'no scorecard leftovers');
assert.ok(!bench.script.includes('REFRESH_MS = 2000'), 'no scorecard refresh timer');
assert.ok(!bench.script.includes('Not measured:'), 'no scorecard notes');
assert.ok(!bench.script.includes('scorecardGroupLabel'), 'no scorecard label helper in the page');
assert.ok(commandsScript.includes("'nativ bench'"), 'speed tests are a named command too');
assert.ok(!ids.includes('team'), 'no team page either');
assert.equal(ids.filter((id) => id === 'benchmarks').length, 1, 'one Benchmarks page');
console.log('scorecard page removal ok');

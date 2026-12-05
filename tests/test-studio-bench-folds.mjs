import assert from 'node:assert/strict';
import { createStudio, run } from './helpers/studio-harness.mjs';
import { wrapPage } from '../src/server/studio-ui/shell/pure.ts';
import { pages } from '../src/server/studio-ui/pages/index.ts';
import { commandsScript } from '../src/server/studio-ui/shell/commands.ts';
import { routerScript } from '../src/server/studio-ui/shell/router.ts';

// Run with `npx tsx tests/test-studio-bench-folds.mjs`.
console.log('--- Benchmarks has no folds; scorecard and bench live in Ctrl K ---');

const script = pages.find((p) => p.id === 'benchmarks').script;
assert.ok(!script.includes('Studio.ui.fold'), 'script builds no fold');
assert.ok(!script.includes('Speed tests'), 'no Speed tests section');
assert.ok(!script.includes('bench-run') && !script.includes('runBenchmark'), 'no run control');

const ctx = createStudio();
run(ctx, `var pipe = { busy: {}, loaded: {}, errors: {}, report: null };
  var api = function () { return new Promise(function () {}); };
  Studio.repaint = function () {};`);
run(ctx, wrapPage(script));
const html = ctx.Studio.pages.benchmarks.render({});
assert.ok(!html.includes('ui-fold') && !html.includes('<details'), 'renders no fold');
assert.ok(!html.includes('Scorecard') && !html.includes('Team'), 'no scorecard or team section');

const ids = pages.map((p) => p.id);
assert.ok(!ids.includes('scorecard') && !ids.includes('team'), 'no Scorecard or Team page');
assert.ok(ids.includes('benchmarks') && ids.includes('agents'));

for (const name of ['nativ scorecard', 'nativ scorecard --by role', 'nativ bench']) {
  assert.ok(commandsScript.includes("'" + name + "'"), 'Ctrl K lists ' + name);
}
assert.ok(commandsScript.includes('Copied. Run it in your terminal.'), 'Enter copies the command');
assert.ok(routerScript.includes("scorecard: 'benchmarks'"), '#scorecard opens Benchmarks');
assert.ok(routerScript.includes("team: 'agents'"), '#team opens Agents');
console.log('bench folds ok');

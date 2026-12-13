import assert from 'node:assert/strict';
import { renderStudioHtml } from '../src/server/studio-ui.ts';
import { createStudio, loadModel, run } from './helpers/studio-harness.mjs';

// Run with `npx tsx tests/test-studio-commands.mjs`.
console.log('--- Studio commands: registry, palette listing, theme ---');

const task = (id, over = {}) => ({
  id, title: `Title of ${id}`, status: 'pending', assignedSubagent: 'backend', dependencies: [],
  targetFiles: [], verificationCommand: 'x', notes: '', isAvailable: true,
  circuitBreaker: { consecutiveFailures: 0, maxThreshold: 3 }, ...over,
});
const api = { milestones: [{ id: 'm1', name: 'One', status: 'in_progress', tasks: [task('task-ready')] }],
  status: { contracts: {}, telemetry: {}, styleDecisions: [] } };

const ctx = createStudio();
loadModel(ctx, api);
run(ctx, `var ran = [], keyed = false, on = true;
Studio.hasKey = function () { return keyed; };
Studio.commands.add({ id: 'a', label: 'Alpha thing', words: 'omega', enabled: function () { return on; },
  run: function () { ran.push('a'); } });
Studio.commands.add({ id: 'k', label: 'Needs key', words: 'secret', needsKey: true, run: function () {} });`);
const labels = (q) => JSON.parse(JSON.stringify(run(ctx, `Studio.paletteItems(${JSON.stringify(q)})`)))
  .map((i) => (i.command ? `cmd:${i.command.label}` : i.task ? i.task.id : 'page'));

assert.deepEqual(labels('alpha'), ['cmd:Alpha thing'], 'by label');
assert.deepEqual(labels('omega'), ['cmd:Alpha thing'], 'by words');
assert.deepEqual(labels('secret'), [], 'key command hidden without a key');
run(ctx, 'keyed = true;');
assert.deepEqual(labels('secret'), ['cmd:Needs key'], 'key command shown with a key');
run(ctx, 'on = false;');
assert.deepEqual(labels('alpha'), [], 'disabled command hidden');
run(ctx, 'on = true;');
assert.ok(labels('task-ready')[0] === 'task-ready', 'tasks come before commands');
assert.match(run(ctx, 'Studio.paletteListHtml(Studio.paletteItems("alpha"), 0)'), /Alpha thing/);
run(ctx, 'Studio.paletteItems("alpha")[0].command.run()');
assert.equal(run(ctx, 'ran.join()'), 'a');
console.log('✔ Commands match by label and words, hide when disabled or keyless, run');

const html = renderStudioHtml({});
for (const w of ['Theme: ', "'Light', 'Dark', 'System'", 'Studio.setTheme', 'Studio.theme', "'Dispatch '"]) {
  assert.ok(html.includes(w), `shell has ${w}`);
}
assert.match(html, /nativ-studio:theme/, 'saved value keeps its key');
console.log('✔ Theme and dispatch commands are in the shell');

for (const w of ["'Connect or disconnect '", 'Studio.openProviderForm(row[0])', "'antigravity', 'Antigravity'"]) {
  assert.ok(html.includes(w), `shell has ${w}`);
}
assert.match(html, /id: 'connect-' \+ row\[0\][^]*?needsKey: true/, 'connect commands need the key');
console.log('✔ Connect commands are in the shell and hidden without the session key');

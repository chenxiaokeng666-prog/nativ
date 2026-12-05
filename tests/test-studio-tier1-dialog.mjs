import assert from 'node:assert/strict';
import { renderStudioHtml } from '../src/server/studio-ui.ts';
import { triageScript } from '../src/server/studio-ui/shell/triage.ts';

// Run with `npx tsx tests/test-studio-tier1-dialog.mjs`.
console.log('--- Studio Tier 1 dialog ---');
const html = renderStudioHtml({ version: '1.0.0' });
const dlg = /<dialog id="t1-dialog"[\s\S]*?<\/dialog>/.exec(html)?.[0];
assert.ok(dlg, 'dialog exists');
for (const id of ['t1-model', 't1-latency', 't1-key', 't1-auto', 't1-evaluated', 't1-resolved', 't1-human']) {
  assert.ok(dlg.includes(`id="${id}"`), id);
}
assert.ok(dlg.includes('Always halts on destructive database operations'), 'safety sentence');
assert.ok(!html.includes('id="t1-chip"') && !html.includes('id="t1-menu"'), 'no chip or menu');
assert.ok(triageScript.includes('Studio.openTier1 = function'), 'openTier1 defined');
assert.ok(/Studio\.commands\.add\(\{\s*id: 'tier1', label: 'Tier 1 AI'/.test(triageScript), 'command registered');
assert.ok(triageScript.includes('t1Opener') && triageScript.includes("openDialog($('t1-dialog'))"));
console.log('ok: studio tier 1 dialog');

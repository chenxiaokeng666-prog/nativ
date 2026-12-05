import assert from 'node:assert/strict';
import { renderStudioHtml } from '../src/server/studio-ui.ts';
import { dialogs } from '../src/server/studio-ui/dialogs/index.ts';
import { settingsDialogScript } from '../src/server/studio-ui/dialogs/settings.ts';

// Run with `npx tsx tests/test-studio-settings-dialog.mjs`.
console.log('--- Studio Settings dialog ---');
const html = renderStudioHtml({ version: '1.0.0' });
const dlg = /<dialog id="settings-dialog"[\s\S]*?<\/dialog>/.exec(html)?.[0];
assert.ok(dlg, 'dialog exists');
assert.ok(dlg.includes('id="settings-save"'), 'Save button');
assert.ok(dialogs.some((d) => d.id === 'settings'), 'listed in dialogs/index.ts');
for (const k of ['id', 'css', 'markup', 'script']) {
  assert.ok(typeof dialogs[0][k] === 'string', 'dialog has ' + k);
}
const paths = [
  'queue.concurrency', 'checks.timeoutSeconds', 'review.timeoutSeconds',
  'limits.cooldownMinutes.default', 'activity.retainDays',
  'benchmarks.targets.firstTryRate', 'benchmarks.targets.fixAttempts',
  'benchmarks.targets.minutesToVerified', 'benchmarks.targets.scopeViolations',
];
for (const p of paths) assert.ok(settingsDialogScript.includes(`'${p}'`), p);
assert.ok(settingsDialogScript.includes("'Default: '"), 'shows defaults');
assert.ok(settingsDialogScript.includes("'Saving...'"), 'Saving state');
assert.ok(settingsDialogScript.includes("toast('Settings saved', 'ok')"), 'success toast');
assert.ok(settingsDialogScript.includes("'Could not save the settings: ' + e.message"), 'server reason');
assert.ok(settingsDialogScript.includes('save.hidden = !Studio.hasKey()'), 'Save hidden without key');
assert.ok(/id: 'settings', label: 'Settings'[\s\S]*?needsKey: true/.test(settingsDialogScript), 'command needs key');
assert.ok(settingsDialogScript.includes('sd.opener.focus()'), 'focus returns');
assert.ok(html.includes('Studio.openSettings = function'), 'wired into the page');
assert.ok(!/api[_-]?key|password|token/i.test(dlg), 'no credential field');
console.log('ok: studio settings dialog');

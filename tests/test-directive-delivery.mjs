import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = (f) => pathToFileURL(path.join(root, 'dist', 'core', f)).href;
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8').replace(/\r\n/g, '\n');

const { directiveText, renderDirective, renderRoleSlice } = await import(dist('setup/directive.js'));
const { renderPlugin } = await import(pathToFileURL(path.join(root, 'scripts', 'sync-plugin.mjs')).href);

// The rendered text comes from the template file, not an embedded copy.
const DIRECTIVE_TEXT = directiveText();
const template = read('templates', 'AGENTS.md');
// The code appends the critical list after the template text.
const body = template.replace(/^# .*\n+/, '').trimEnd();
assert.ok(renderDirective().trim().startsWith(body));
assert.ok(renderDirective().includes('## Roles'));
assert.ok(renderDirective().includes('nativ <group> help <verb>'));
assert.ok(renderDirective().includes('nativ plan help agree'));
assert.ok(!read('src', 'core', 'setup', 'directive.ts').includes('## Roles'));

// The source holds the role table, task loop and air-gap.
for (const heading of ['## Roles', '## Task loop', '## Air-gap (critical)']) {
  assert.ok(DIRECTIVE_TEXT.includes(heading), heading);
}

// SessionStart delivers the source text for the project manager.
const src = read('src', 'core', 'setup', 'session-context.ts');
assert.ok(src.includes("from './directive.js'"));
assert.ok(src.includes('directiveText()'));

// Every plugin agent body, as generated, carries its role slice; the checked-in file matches.
const files = await renderPlugin(root);
const roles = ['architect', 'documenter', 'explorer', 'researcher', 'verifier', 'worker'];
for (const role of roles) {
  const rel = `plugin/agents/${role}.md`;
  const body = files.get(rel);
  assert.ok(body.includes(renderRoleSlice(role)), `${role} body lacks its slice`);
  assert.equal(read(...rel.split('/')), body.replace(/\r\n/g, '\n'), `${rel} is stale`);
}
assert.throws(() => renderRoleSlice('nobody'));
console.log('directive delivery ok');

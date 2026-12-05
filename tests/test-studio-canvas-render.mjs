// Checks the canvas renderer on two small sample files and on broken copies of them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderCanvas, describeCanvas, CanvasError } from '../scripts/studio-visual/canvas.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.join(here, 'fixtures', 'studio-canvas');
const sample = path.join(fixtures, 'sample.dc.html');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-render-'));
let passed = 0;

function check(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

// Copies the samples to a scratch folder, changes the main one, and returns its path.
function broken(name, edit) {
  const dir = fs.mkdtempSync(path.join(scratch, 'case-'));
  fs.copyFileSync(path.join(fixtures, 'sample-child.dc.html'), path.join(dir, 'sample-child.dc.html'));
  const file = path.join(dir, `${name}.dc.html`);
  fs.writeFileSync(file, edit(fs.readFileSync(sample, 'utf8')));
  return file;
}

function failsNaming(file, ...words) {
  assert.throws(() => renderCanvas(file), (err) => {
    assert.ok(err instanceof CanvasError, `expected CanvasError, got ${err}`);
    for (const w of [path.basename(file), ...words]) assert.ok(err.message.includes(w), err.message);
    return true;
  });
}

const main = renderCanvas(sample);

check('values, loops, nested loops and conditions render', () => {
  assert.match(main, /<h1>Sample &lt;b&gt;<\/h1>/);
  assert.match(main, /Ada says a &quot;quote&quot; &amp; more/);
  assert.match(main, /<li>g1:a<\/li><li>g1:b<\/li>/);
  assert.match(main, /<li>g2:c<\/li>/);
  assert.match(main, /Main view/);
  assert.doesNotMatch(main, /Other view/);
});

check('attribute values are escaped and class and style bindings fill in', () => {
  assert.match(main, /title="a &quot;quote&quot; &amp; more"/);
  assert.match(main, /style="background: #000000"/);
  assert.match(main, /aria-selected="true"/);
  assert.match(main, /aria-selected="false"/);
});

check('a true value on disabled is a bare attribute, false leaves it out', () => {
  assert.equal((main.match(/ disabled>/g) || []).length, 1);
});

check('click handlers and editor hints never reach the output', () => {
  assert.doesNotMatch(main, /onClick|hint-|pick/);
});

check('the imported file is inlined with its prop and its style', () => {
  assert.match(main, /<nav class="kid" style="color: #222222">Active: two<\/nav>/);
  assert.match(main, /\.kid\{padding:4px\}/);
  assert.match(main, /\.row\{display:flex\}/);
});

check('no template syntax, import tag, outside link or script is left', () => {
  assert.doesNotMatch(main, /\{\{|sc-|dc-import|x-dc|helmet|https?:\/\/|<script|<link/);
});

check('the import prop default is used when none is given', () => {
  const child = renderCanvas(path.join(fixtures, 'sample-child.dc.html'));
  assert.match(child, /Active: one/);
  const set = renderCanvas(path.join(fixtures, 'sample-child.dc.html'), { props: { active: 'two' } });
  assert.match(set, /Active: two/);
});

check('a chosen state gives that view', () => {
  const other = renderCanvas(sample, { state: { view: 'other' } });
  assert.match(other, /Other view/);
  assert.doesNotMatch(other, /Main view/);
  assert.match(other, /style="background: #ffffff"/);
  assert.deepEqual(describeCanvas(sample).state, { view: 'main' });
});

check('an unknown state name or prop is an error that names the file', () => {
  assert.throws(() => renderCanvas(sample, { state: { nope: 1 } }), /sample\.dc\.html.*nope/);
  assert.throws(() => renderCanvas(sample, { props: { nope: 1 } }), /sample\.dc\.html.*nope/);
});

check('an unknown tag is an error naming file and tag', () => {
  failsNaming(broken('tag', (s) => s.replace('<h1>', '<sc-wat>').replace('</h1>', '</sc-wat>')), 'sc-wat');
});

check('an unsupported binding is an error naming file and binding', () => {
  failsNaming(broken('expr', (s) => s.replace('{{title}}', '{{title + 1}}')), 'title + 1');
});

check('a missing value is an error naming file and binding', () => {
  failsNaming(broken('miss', (s) => s.replace('{{title}}', '{{nothing}}')), 'nothing');
  failsNaming(broken('deep', (s) => s.replace('{{title}}', '{{user.age}}')), 'user.age');
});

check('a function or an object used as text is an error', () => {
  failsNaming(broken('fn', (s) => s.replace('{{title}}', '{{tabs}}')), 'tabs');
});

check('a missing import is an error naming file and import', () => {
  failsNaming(broken('imp', (s) => s.replace('sample-child', 'gone')), 'dc-import', 'gone');
});

check('a missing canvas file is an error naming it', () => {
  failsNaming(path.join(scratch, 'absent.dc.html'));
});

check('component logic cannot reach process, require or the file system', () => {
  for (const peek of ['process.env', 'require("fs")', 'fetch("http://127.0.0.1")', 'eval("1")']) {
    const file = broken('peek', (s) => s.replace("title: 'Sample <b>'", `title: String(${peek})`));
    failsNaming(file, 'component logic failed');
  }
});

check('component logic that never ends is stopped by the timeout', () => {
  const file = broken('loop', (s) => s.replace('const view', 'for (;;) {} const view'));
  assert.throws(() => renderCanvas(file, { timeoutMs: 200 }), /component logic failed/);
});

fs.rmSync(scratch, { recursive: true, force: true });
console.log(`${passed} checks passed`);

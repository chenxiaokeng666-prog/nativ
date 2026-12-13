import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createStudio, run } from './helpers/studio-harness.mjs';
import { transcriptScript } from '../src/server/studio-ui/pages/transcript/script.ts';
import { transcriptPage } from '../src/server/studio-ui/pages/transcript/index.ts';
import { pages } from '../src/server/studio-ui/pages/index.ts';

// Run with `npx tsx tests/test-studio-transcript.mjs`.
console.log('--- Studio transcript page ---');

const T = '2026-12-04T15:03:00Z';
const ev = (seq, step, kind, rest) => ({ v: 2, seq, at: T, step, kind, ...rest });
const events = [
  ev(1, 0, 'brief', { text: 'Do the <task>', engine: 'claude', model: 'sonnet' }),
  ev(2, 1, 'say', { text: 'Reading files' }),
  ev(3, 1, 'tool', { tool: 'Read', target: 'a.ts', result: '40 lines', ok: true }),
  ev(4, 2, 'edit', { path: 'a.ts', added: 2, removed: 1, diff: '-old\n+new\n+more' }),
  ev(5, 6, 'owner', { text: 'Be careful', deliveredStep: 6 }),
  ev(6, 7, 'check', { command: 'npm test', attempt: 1, pass: true, summary: 'ok', raw: 'RAW' }),
];

let page = null;
let listener = null;
const calls = [];
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const shell = createStudio();
const call = (name, ...args) => run(shell, `Studio.ui.${name}(${args.map((a) => JSON.stringify(a)).join(',')})`);
const Studio = {
  ui: { esc, button: (p) => call('button', p), pills: (i, s) => call('pills', i, s),
    fold: (p) => call('fold', p), skeleton: () => 'skeleton' },
  names: shell.Studio.names,
  hasKey: () => true,
  registerPage: (id, p) => { page = p; },
  repaint: () => {},
  go: () => {},
};
const api = (url) => { calls.push(url); return Promise.resolve({ ok: true, events }); };
function EventSource() {
  this.addEventListener = (n, f) => { if (n === 'transcript_event') listener = f; };
  this.close = () => {};
}
const ctx = vm.createContext({ pipe: { runs: [] }, document: { getElementById: () => null }, Studio, api, toast: () => {}, EventSource });
vm.runInContext(transcriptScript, ctx);

assert.equal(transcriptPage.id, 'transcripts');
assert.ok(pages.includes(transcriptPage));
assert.equal(typeof Studio.openRunList, 'undefined', 'no run list opener');
assert.equal(transcriptPage.nav, false, 'no sidebar or palette entry');

Studio.openTranscript('run-1', 'task-241');
page.onShow();
await new Promise((r) => setTimeout(r, 0));
assert.match(calls[0], /transcripts\/lane\?id=run-1&after=0/);

const html = page.render();
assert.match(html, /data-act="tr-agents">Agents<\/button> \/ Worker · task-241/);
assert.match(html, /Full transcript/);
assert.match(html, /Pause after step/);
assert.match(html, /Steps<\/div><div class="fact-value">7 · live/);
assert.match(html, /Files changed<\/div><div class="fact-value">1 <span class="plus">\+2<\/span> <span class="minus">−1/);
assert.match(html, /Passed · try 1/);
assert.match(html, /Do the &lt;task>/);
assert.match(html, /delivered at step 6/);
assert.match(html, /class="dl add" data-raw/);
assert.match(html, /<details class="ui-fold">/);
assert.match(html, /Working… new steps/);

const kindsFor = (key) => {
  page.actions['tr-filter']({ getAttribute: (n) => (n === 'data-pill' ? key : null) });
  return [...page.render().matchAll(/<li class="row" data-kind="(\w+)"/g)].map((m) => m[1]);
};
const uniq = (list) => [...new Set(list)].sort();
assert.deepEqual(uniq(kindsFor('messages')), ['brief', 'owner', 'say']);
assert.deepEqual(uniq(kindsFor('tools')), ['check', 'tool']);
assert.deepEqual(kindsFor('files'), ['edit']);
assert.equal(kindsFor('all').length, 6);

const live = (runId, event) => listener({ data: JSON.stringify({ runId, event }) });
live('other', ev(7, 8, 'say', { text: 'X' }));
assert.equal(kindsFor('all').length, 6, 'other run ignored');
live('run-1', ev(7, 8, 'say', { text: 'Live!' }));
assert.match(page.render(), /Live!/);
live('run-1', ev(8, 8, 'status', { state: 'done' }));
assert.doesNotMatch(page.render(), /Working… new steps/);

console.log('PASS');

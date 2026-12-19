import assert from 'node:assert/strict';
import vm from 'node:vm';
import { modelsScript } from '../src/server/studio-ui/pages/models/script.ts';
import { modelsCss } from '../src/server/studio-ui/pages/models/styles.ts';
import { createStudio } from './helpers/studio-harness.mjs';

// Run with `npx tsx tests/test-studio-model-families.mjs`.
console.log('--- Studio model family cards ---');

const model = { id: 'sonnet', label: 'Sonnet', efforts: ['low', 'high'], locked: false };
const prov = (id, family, state, models = []) => ({ id, family, label: id, via: 'cli', state, expiresAt: null,
  models });
const answers = {
  'claude-cli': prov('claude-cli', 'claude', 'connected', [model]),
  'claude-api': prov('claude-api', 'claude', 'signed-out'),
  'codex-cli': prov('codex-cli', 'openai', 'signed-out'),
  'openai-api': prov('openai-api', 'openai', 'signed-out'),
  'gemini-cli': prov('gemini-cli', 'gemini', 'connected', [model]),
  'gemini-api': prov('gemini-api', 'gemini', 'signed-out'),
  'antigravity-cli': prov('antigravity-cli', 'antigravity', 'signed-out'),
};

let now = 1_000_000;
const clock = { now: () => now, parse: Date.parse };
const parts = {};
const panel = { querySelector: (sel) => {
  const key = /data-family="(\w+)"/.exec(sel)[1] + /data-part="(\w+)"/.exec(sel)[1];
  return (parts[key] = parts[key] || { innerHTML: '' });
} };
const document = { getElementById: () => panel, addEventListener: () => {} };
const asked = [];
const pipe = { providers: [], providerErrors: {}, session: { human: false } };
const Studio = createStudio().Studio;
let page = null;
Studio.registerPage = (id, p) => { page = p; };
Studio.repaint = () => {};
Studio.state.view = 'models';
const api = () => Promise.resolve({ settings: {}, defaults: {} });
const ctx = vm.createContext({ Studio, api, postJson: (u, b) => { asked.push(b.provider); return Promise.resolve({ providers: [] }); }, document, pipe,
  window: { confirm: () => true }, toast: () => {}, setTimeout: () => 0, Date: clock, Promise, JSON, Number,
  Object, Math, fetchPipeline: () => Promise.resolve(),
  fetchProviderOne: (id) => { asked.push(id); return Promise.resolve(); },
  setProvider: (p) => { pipe.providers = pipe.providers.filter((x) => x.id !== p.id).concat([p]); } });
vm.runInContext(modelsScript, ctx);
const answer = (id) => { pipe.providers = pipe.providers.concat([answers[id]]); };
const card = (html, f) => html.split('<section class="fam-card"').find((c) => c.includes(`data-family="${f}"`));

// Four cards at once, each with its avatar and name, before any provider answers.
page.onShow();
let html = page.render();
for (const name of ['Claude', 'OpenAI', 'Gemini', 'Antigravity']) {
  assert.ok(html.includes(`fam-name">${name}<`), `${name} card shows at once`);
}
assert.equal((html.match(/class="fam-card"/g) || []).length, 4, 'four cards, not seven');
assert.ok(!/class="state"|class="[^"]*\bstate\b[^"]*"/.test(html), 'no padded state class');
assert.ok((html.match(/Checking\.\.\./g) || []).length === 4, 'all four are checking');

// Each row shares the height above the forms, even when just one form opens.
assert.match(modelsCss, /\.fam-card\s*\{[^}]*grid-row: span 2;[^}]*grid-template-rows: subgrid/);
assert.match(modelsCss, /\.fam-act\s*\{[^}]*margin-top: auto/, 'actions align below wrapped text');

// Answers fill cards one by one; one is late, one never answers.
['claude-cli', 'claude-api', 'codex-cli', 'openai-api', 'gemini-cli', 'gemini-api'].forEach(answer);
now += 1000;
html = page.render();
assert.ok(card(html, 'claude').includes('Connected') && card(html, 'claude').includes('Re-check'), 'claude done');
assert.ok(card(html, 'claude').includes('1 model found · effort levels supported'), 'models line');
assert.ok(card(html, 'claude').includes('Claude Code CLI · API key'), 'via line');
assert.ok(card(html, 'openai').includes('Not signed in') && card(html, 'openai').includes('How to get access'), 'openai');
assert.ok(card(html, 'gemini').includes('thinking budget supported') || card(html, 'gemini').includes('effort'), 'gemini');
assert.ok(card(html, 'antigravity').includes('Checking...'), 'one card still checking');
assert.ok(!card(html, 'antigravity').includes('Retry'), 'no retry before the wait is over');
now += 15000;
html = page.render();
assert.ok(card(html, 'antigravity').includes('No answer') && card(html, 'antigravity').includes('Retry'), 'no answer');
console.log('ok cards fill in');

// Without the session key the steps are commands to run, with no key field and no buttons.
await page.actions['models-access']({ getAttribute: () => 'openai' });
const open = parts.openaiform.innerHTML;
assert.ok(open.includes('codex login'), 'the command to run');
assert.ok(open.includes('NATIV_OPENAI_API_KEY'), 'the variable to set');
assert.ok(!open.includes('type="password"') && !open.includes('models-connect'), 'hidden without the session key');

// With the key, the form appears and a re-check of one card leaves the others and the form alone.
pipe.session.human = true;
await page.actions['models-access']({ getAttribute: () => 'openai' });
await page.actions['models-access']({ getAttribute: () => 'openai' });
assert.ok(parts.openaiform.innerHTML.includes('type="password"'), 'key field with the key');
const formBefore = parts.openaiform.innerHTML;
const geminiBefore = parts.geminihead && parts.geminihead.innerHTML;
asked.length = 0;
await page.actions['models-recheck']({ getAttribute: () => 'claude' });
assert.deepEqual(asked.sort(), ['claude-api', 'claude-cli'], 'only that card is asked');
assert.equal(parts.openaiform.innerHTML, formBefore, 'open form left alone');
assert.equal(parts.geminihead && parts.geminihead.innerHTML, geminiBefore, 'other cards left alone');
console.log('ok connect steps and refresh');

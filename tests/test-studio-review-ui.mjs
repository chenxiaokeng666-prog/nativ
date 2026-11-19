import assert from 'node:assert/strict';
import vm from 'node:vm';
import { reviewScript } from '../dist/server/studio-ui/pages/review/script.js';
import { reviewPage } from '../dist/server/studio-ui/pages/review/index.js';
import { pages } from '../dist/server/studio-ui/pages/index.js';

// Run with `npm run build && npx tsx tests/test-studio-review-ui.mjs`.
console.log('--- Studio Review page: states, actions and keyless variant ---');

assert.equal(reviewPage.id, 'review');
const ids = pages.map((p) => p.id);
assert.equal(ids.indexOf('review'), ids.indexOf('activity') + 1);
assert.ok(!reviewScript.includes('`') && !reviewScript.includes('${'));

const entry = (id, extra = {}) => ({
  id, at: '2026-11-19T14:02:00.000Z', kind: 'lesson', ref: 'ls-1', summary: `Summary ${id}`,
  decision: 'approved', reason: 'fits', decider: { kind: 'agent', role: 'architect', provider: 'x', model: 'sonnet' },
  undo: { status: 'available', restores: 'The lesson goes back to proposed.' }, ...extra,
});

function load({ human, entries, errors = {} }) {
  let page = null;
  const calls = [];
  const toasts = [];
  const ctx = {
    Studio: {
      ui: { esc: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;') },
      registerPage: (id, def) => { page = def; },
      repaint: () => {},
    },
    pipe: { session: { human }, digest: { entries, unread: 0 }, errors },
    localStorage: { getItem: () => null, setItem: () => {} },
    errorCard: (what, msg) => `<error>${msg}</error>`,
    staleNote: () => '',
    fetchPipeline: () => {},
    copyText: () => {},
    toast: (m, k) => toasts.push([m, k]),
    postJson: (path, body) => {
      calls.push([path, body]);
      return ctx.reply(path);
    },
    reply: () => Promise.resolve({ ok: true }),
    Date, Promise,
  };
  vm.createContext(ctx);
  vm.runInContext(reviewScript, ctx);
  const el = (act, id) => ({ getAttribute: (n) => (n === 'data-id' ? id : n === 'data-f' ? id : null) });
  return { ctx, page, calls, toasts, el };
}

const one = [entry('rd-012')];
let s = load({ human: true, entries: one });
let html = s.page.render();
assert.ok(html.includes('0 to review') === false);
assert.ok(html.includes('1 to review'));
assert.ok(html.includes('Lesson') && html.includes('by architect agent (sonnet)'));
assert.ok(html.includes('fits the plan'));
assert.ok(html.includes('data-act="rv-undo"') && html.includes('Looks right'));
assert.equal(typeof s.ctx.Studio.reviewRow, 'function');

// Inline confirm, then a failing undo is not optimistic.
s.page.actions['rv-undo'](s.el('', 'rd-012'));
html = s.page.render();
assert.ok(html.includes('Undo rd-012? The lesson goes back to proposed.'));
assert.ok(html.includes('rv-confirm') && html.includes('rv-cancel'));
s.ctx.reply = () => Promise.reject(new Error('Undo refused: plan moved on'));
s.page.actions['rv-confirm'](s.el('', 'rd-012'));
assert.ok(s.page.render().includes('Undoing...'));
await new Promise((r) => setTimeout(r, 0));
assert.equal(JSON.stringify(s.calls[0]), JSON.stringify(['/api/pipeline/digest/undo', { id: 'rd-012' }]));
assert.ok(s.toasts[0][0].includes('Undo refused'));
assert.ok(s.page.render().includes('data-act="rv-undo"'));

// Looks right is optimistic and rolls back on failure.
s.ctx.reply = () => Promise.reject(new Error('HUMAN_KEY_REQUIRED'));
s.page.actions['rv-seen'](s.el('', 'rd-012'));
assert.ok(s.page.render().includes('Nothing to review.'));
await new Promise((r) => setTimeout(r, 0));
assert.ok(s.page.render().includes('Summary rd-012'));
assert.equal(s.toasts.length, 2);

// Without a key: command and Copy, no buttons.
s = load({ human: false, entries: one });
html = s.page.render();
assert.ok(html.includes('nativ digest undo rd-012') && html.includes('Copy'));
assert.ok(html.includes('Open Studio from your terminal'));
assert.ok(!html.includes('rv-undo') && !html.includes('Looks right'));

// Undone row, empty, filter-empty and error states.
s = load({ human: true, entries: [entry('rd-1', { undo: { status: 'undone', undoneBy: 'ana', undoneAt: '2026-11-19T14:02:00.000Z' } })] });
s.page.actions['rv-filter'](s.el('', 'undone'));
assert.ok(s.page.render().includes('Undone by ana at'));
assert.ok(load({ human: true, entries: [] }).page.render().includes('No agent decisions yet.'));
assert.ok(s.page.skeleton().includes('skel'));
const bad = load({ human: true, entries: [], errors: { digest: 'boom' } });
assert.ok(bad.page.render().includes('boom'));
console.log('ok');

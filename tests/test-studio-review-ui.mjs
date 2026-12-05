import assert from 'node:assert/strict';
import vm from 'node:vm';
import { reviewScript } from '../dist/server/studio-ui/pages/review/script.js';
import { reviewQueueScript } from '../dist/server/studio-ui/shell/review-queue.js';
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
    fetchPipeline: () => Promise.resolve(),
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
  vm.runInContext(reviewQueueScript, ctx);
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

// Bulk review: low-risk group, Mark all good, Undo banner and the one-click group.
function bulkLoad(extra = {}) {
  const s = load({ human: true, entries: [] });
  const esc = s.ctx.Studio.ui.esc;
  const ctx2 = s.ctx;
  ctx2.esc = esc;
  ctx2.Studio.tiles = {
    frame: (p) => `<tile>${p.title}${p.body || ''}</tile>`,
    feedRow: (p) => `<row>${p.title}:${p.detail}</row>`,
  };
  ctx2.Studio.right = {
    reviewSummary: (p) => (p.batch
      ? `<b>${p.batch.items.length} approved</b><button data-act="rv-bulk-undo" data-undo="${p.batch.id}">Undo</button>`
      : `<b>${p.lessons + p.planChanges} waiting</b><button data-act="rv-bulk">Mark all good</button>`),
  };
  ctx2.Studio.go = (v) => { ctx2.went = v; };
  ctx2.Date = Date;
  ctx2.pipe.lessons = [{ id: 'ls-1', status: 'proposed', insight: 'Use tabs' }];
  ctx2.pipe.planChanges = [
    { id: 'pc-1', status: 'proposed', change: { notes: 'x' }, reason: 'Reorder' },
    { id: 'pc-2', status: 'proposed', change: { dropTask: 'task-1' }, reason: 'Drop it' },
    { id: 'pc-3', status: 'proposed', review: { held: true }, change: { notes: 'y' } },
  ];
  ctx2.pipe.escalations = [{ id: 'esc-1', type: 'credential' }];
  Object.assign(ctx2.pipe, extra);
  return s;
}

const b = bulkLoad();
let bhtml = b.page.render();
assert.ok(bhtml.includes('Low risk · 2') && bhtml.includes('Use tabs') && bhtml.includes('Reorder'));
assert.ok(bhtml.includes('data-act="rv-bulk"'));
assert.ok(bhtml.includes('Needs one click each · 2'));
assert.ok(bhtml.includes('Drop it') && bhtml.includes('esc-1') === false || bhtml.includes('credential'));
assert.ok(bhtml.includes('data-act="rv-details"') && bhtml.includes('data-act="rv-decide"'));
// Drops, held items and escalations never reach the low-risk group or the bulk request.
const lowPart = bhtml.split('Needs one click each')[0];
assert.ok(!lowPart.includes('Drop it') && !lowPart.includes('credential'));
b.ctx.reply = () => Promise.resolve({ ok: true, batchId: 'bk-1', approved: ['ls-1', 'pc-1'], skipped: [] });
b.page.actions['rv-bulk']();
// The rows leave and the banner shows at once, before the server answers.
assert.ok(b.page.render().includes('2 approved'));
assert.ok(!b.page.render().includes('Low risk · 2'));
await new Promise((r) => setTimeout(r, 0));
assert.equal(JSON.stringify(b.calls[0]), JSON.stringify(['/api/pipeline/review/bulk', { ids: ['ls-1', 'pc-1'] }]));
bhtml = b.page.render();
assert.ok(bhtml.includes('2 approved') && bhtml.includes('data-act="rv-bulk-undo"'));

// Undo clears the banner; an expired window clears it and tells the owner.
b.ctx.reply = () => Promise.resolve({ ok: true });
b.page.actions['rv-bulk-undo']();
await new Promise((r) => setTimeout(r, 0));
assert.equal(b.calls[1][0], '/api/pipeline/review/bulk/undo');
assert.equal(b.calls[1][1].batchId, 'bk-1');
assert.ok(!b.page.render().includes("rv-bulk-undo"));
b.ctx.reply = () => Promise.resolve({ ok: true, batchId: 'bk-2', approved: ['ls-1'], skipped: [] });
b.page.actions['rv-bulk']();
await new Promise((r) => setTimeout(r, 0));
b.ctx.reply = () => Promise.reject(Object.assign(new Error('Undo window passed'), { code: 'UNDO_EXPIRED' }));
b.page.actions['rv-bulk-undo']();
await new Promise((r) => setTimeout(r, 0));
assert.ok(b.toasts.some((t) => t[0].includes('Undo window passed')));
assert.ok(!b.page.render().includes("data-undo"));
b.page.actions['rv-decide']();
assert.equal(b.ctx.went, 'home');

// A failed bulk request puts the rows back and tells the owner.
const f = bulkLoad();
f.ctx.reply = () => Promise.reject(new Error('Bulk refused'));
f.page.actions['rv-bulk']();
assert.ok(!f.page.render().includes('Low risk · 2'));
await new Promise((r) => setTimeout(r, 0));
assert.ok(f.page.render().includes('Low risk · 2'));
assert.ok(f.toasts.some((t) => t[0] === 'Bulk refused'));

// Decided entries are never open rows, however full the digest is.
const decided = ['approved', 'rejected', 'applied'].map((d, i) => entry(`rd-${i}`, { decision: d, ref: ['ls-1', 'pc-1', 'pc-2'][i] }));
const d = bulkLoad({ digest: { entries: decided, unread: 0 } });
const q = d.ctx.Studio.reviewQueue;
assert.equal(q.lowCount, 0);
assert.equal(q.oneCount, 1);
assert.equal(q.count, 1);
console.log('ok bulk');

import assert from 'node:assert/strict';
import { createStudio, run } from './helpers/studio-harness.mjs';

// Run with `npx tsx tests/test-studio-right-panel.mjs`.
console.log('--- Studio right panel ---');
const ctx = createStudio();
const call = (name, arg) => {
  ctx.__arg = arg;
  return run(ctx, `Studio.right.${name}(__arg)`);
};
const needsYouHtml = (p) => call('needsYou', p);
const reviewSummaryHtml = (p) => call('reviewSummary', p);
const card = {
  id: 'att-1', kind: 'provider_auth', provider: 'Claude', model: null, roles: [], runIds: [],
  taskIds: [], message: 'Sign-in <expired>', raisedAt: 'x', resolvedAt: null,
  actions: [
    { id: 'sign_in', label: 'Sign in again', recommended: true },
    { id: 'move_provider', label: 'Move both to Gemini', recommended: false },
  ],
};
const rows = [{ id: 'r1', kind: 'task', text: 'Task blocked' }];
let html = needsYouHtml({ cards: [card], rows, hasKey: true });
assert.match(html, /Sign-in expired · Claude/);
assert.match(html, /Sign in again \(Recommended\)/);
assert.match(html, /pill bad" data-fact="needs-you">2</);
assert.match(html, /Sign-in &lt;expired&gt;/);
assert.match(html, /Task blocked/);
html = needsYouHtml({ cards: [card], rows, hasKey: false });
assert.doesNotMatch(html, /<button/);
console.log('ok needs-you cards, buttons hidden without a key');

const at = '2026-01-01T00:00:00.000Z';
const t0 = Date.parse(at);
const batch = { id: 'b1', at, items: [{}, {}, {}] };
const base = { lessons: 4, planChanges: 2, batch: null, hasKey: true, now: t0 };
html = reviewSummaryHtml(base);
assert.match(html, /data-fact="review-count" data-count="6">Review · 6 waiting/);
assert.match(html, /4 lessons · 2 plan changes, all low risk/);
assert.match(html, /Mark all good/);
assert.match(html, /data-act="rv-bulk"/);
assert.doesNotMatch(reviewSummaryHtml({ ...base, hasKey: false }), /<button/);
html = reviewSummaryHtml({ ...base, batch, now: t0 + 9 * 60000 });
assert.match(html, /3 approved/);
assert.match(html, /data-undo="b1"/);
assert.match(html, /data-act="rv-bulk-undo" data-undo="b1"/);
html = reviewSummaryHtml({ ...base, lessons: 0, planChanges: 0, batch, now: t0 + 11 * 60000 });
assert.doesNotMatch(html, /Undo/);
console.log('ok review summary, undo window');

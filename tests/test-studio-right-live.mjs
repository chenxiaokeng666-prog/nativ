import assert from 'node:assert/strict';
import { createStudio, run } from './helpers/studio-harness.mjs';
import { reviewQueueScript } from '../src/server/studio-ui/shell/review-queue.ts';

// Run with `npx tsx tests/test-studio-right-live.mjs`.
console.log('--- Studio right panel, live data ---');
const ctx = createStudio();
const card = (id, kind, provider, roles, actions) => ({ id, kind, provider, model: null, roles, runIds: [],
  taskIds: [], message: `msg ${id}`, raisedAt: 'x', resolvedAt: null, actions });
const signIn = card('a1', 'provider_auth', 'claude-cli', ['worker', 'architect'], [
  { id: 'sign_in', label: 'Sign in again', recommended: true }, { id: 'move_provider', label: 'Move' }]);
const provider = (id, family, state) => ({ id, family, state });
const empty = { low: [], one: [], batch: null };
const env = (extra) => ({ attention: [signIn], providers: [provider('gemini-cli', 'gemini', 'connected')],
  hasKey: true, now: 0, pending: {}, loaded: { attention: true }, errors: {}, queue: empty, ...extra });
const panel = (e) => { ctx.__env = e; return run(ctx, 'Studio.right.panel(__env)'); };

let html = panel(env());
assert.match(html, /Sign-in expired · Claude/);
assert.match(html, /Move both to Gemini/);
assert.match(html, /data-provider="gemini-cli"/);
assert.match(html, /They resume on their own/);
assert.match(html, /data-fact="needs-you">1</);
html = panel(env({ providers: [provider('claude-api', 'claude', 'connected')] }));
assert.doesNotMatch(html, /Move both/);
html = panel(env({ attention: [{ ...signIn, roles: ['worker'] }] }));
assert.match(html, /Move 1 to Gemini/);
console.log('ok cards use the real provider and only offer another connected family');

html = panel(env({ pending: { 'a1:sign_in': true } }));
assert.match(html, /disabled[^>]*>Signing in\.\.\./);
assert.doesNotMatch(panel(env({ hasKey: false })), /<button/);
assert.match(panel(env({ attention: [] })), /Nothing needs you\./);
assert.doesNotMatch(panel(env({ attention: [] })), /pill/);
assert.match(panel(env({ loaded: {} })), /skeleton/);
html = panel(env({ loaded: {}, errors: { attention: 'down' } }));
assert.match(html, /data-act="retry" data-key="attention">Retry/);
console.log('ok pending, no key, empty, loading and error');

// The review row, the sidebar and the review queue count the same rows.
const lesson = (id, status = 'proposed') => ({ id, status, insight: id });
const change = (id, body) => ({ id, status: 'proposed', change: body, reason: id });
ctx.__pipe = {
  lessons: [lesson('ln-1'), lesson('ln-2'), lesson('ln-3')],
  planChanges: [change('pc-1', { notes: 'n' }), change('pc-2', { title: 'new' })],
  escalations: [], digest: { entries: [{ ref: 'ln-3', decision: 'approved' }] }
};
run(ctx, 'var pipe = __pipe; var rq_unused = 0;');
run(ctx, reviewQueueScript);
const q = run(ctx, 'Studio.reviewQueue');
assert.equal(q.lowCount, 3);
assert.equal(q.oneCount, 1);
assert.equal(q.count, 4);
ctx.__q = { low: [...q.low], one: [...q.one], batch: null };
html = panel(env({ queue: ctx.__q }));
assert.match(html, /data-fact="review-count" data-count="4">Review · 4 waiting/);
assert.match(html, /2 lessons · 2 plan changes/);
assert.doesNotMatch(html, /all low risk/);
ctx.__side = { model: { reviewUnread: q.count }, view: 'home', liveCount: 0 };
assert.match(run(ctx, 'Studio.sidebarHtml(__side)'), />4</);
console.log('ok review row count equals the queue and the sidebar');

const at = new Date(0).toISOString();
html = panel(env({ queue: { low: [], one: [], batch: { id: 'b', at, items: [1, 2] } }, now: 60000 }));
assert.match(html, /2 approved/);
assert.match(html, /data-act="rv-bulk-undo"/);
html = panel(env({ queue: { low: [], one: [], batch: { id: 'b', at, items: [1, 2] } }, now: 11 * 60000 }));
assert.doesNotMatch(html, /Undo/);
console.log('ok undo lasts ten minutes');

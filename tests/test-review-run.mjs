// Review runs: routing by proposer role, verdict apply, digest, holds, provider failures and the lock.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runReviews } from '../dist/core/review/review-run.js';
import { listDigest } from '../dist/core/review-digest.js';
import { ProviderError } from '../dist/providers/types.js';

delete process.env.NATIV_ROLE;
const roots = [];
const task = (id, extra = {}) => ({
  id, title: id, description: 'd', assignedSubagent: 'backend', dependencies: [], targetFiles: ['a.ts'],
  status: 'pending', verificationCommand: 'true', ...extra,
});

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-review-run-'));
  roots.push(root);
  fs.mkdirSync(path.join(root, '.ai'));
  const write = (n, v) => fs.writeFileSync(path.join(root, '.ai', n), JSON.stringify(v));
  write('master_plan.json', {
    version: '1.0.0', projectName: 'd', lastUpdated: 'x', overallStatus: 'in_progress', activeMilestoneId: 'm1',
    milestones: [{ id: 'm1', name: 'M', status: 'in_progress', tasks: [
      task('t1', { notes: 'old' }), task('t2', { status: 'blocked' }),
    ] }],
  });
  write('learnings.json', { version: '1.0.0', learnings: [
    {
      id: 'learn-01', status: 'proposed', insight: 'Fact one', createdAt: '2026-01-01',
      proposer: { role: 'verifier' },
    },
    { id: 'learn-02', status: 'proposed', insight: 'Fact two', createdAt: '2026-01-02' },
    { id: 'learn-03', status: 'proposed', insight: 'Scoped', files: ['.ai/x.json'], createdAt: '2026-01-03' },
  ] });
  write('plan_changes.json', { version: '1.0.0', changes: [
    { id: 'pc-01', status: 'proposed', taskId: 't1', reason: 'r', createdAt: '2026-01-04',
      change: { notes: 'new' }, proposer: { role: 'architect' } },
  ] });
  write('code_style.json', {
    version: 1, scannedAt: {}, languages: [], formatters: [], project: {}, folders: {}, patterns: [],
    decisions: [{ rule: 'raw-sql', status: 'pending', evidence: { count: 2, files: ['a.ts'] }, decidedAt: null }],
  });
  write('escalation.json', { version: '1', escalations: [
    { id: 'esc-01', taskId: 't2', type: 'architectural_ambiguity', reportedBy: 'backend', timestamp: '2026-01-05',
      summary: 'needs file', details: 'missing b.ts', affectedContracts: [], status: 'pending_review',
      classification: 'AUTO_RESOLVE' },
  ] });
  const read = (n) => JSON.parse(fs.readFileSync(path.join(root, '.ai', n), 'utf8'));
  return { root, read };
}

const answer = (o) => JSON.stringify({ reason: 'fits', note: 'ok', ...o });

function fake(byKind) {
  const calls = [];
  const complete = async (role, _root, req) => {
    const proposal = req.prompt.split('```')[1] ?? '';
    const keys = Object.keys(byKind);
    // A key 'role|text' only matches that role; plan change packets now quote the escalation text.
    const mine = keys.find((k) => k.startsWith(role + '|') && proposal.includes(k.split('|')[1]));
    const plain = keys.find((k) => !k.includes('|') && proposal.includes(k));
    const kind = mine ?? plain ?? 'default';
    calls.push({ role, kind, prompt: req.prompt });
    const v = byKind[kind] ?? byKind.default;
    if (v instanceof Error) throw v;
    return { provider: 'fake', model: 'sonnet', text: v };
  };
  return { complete, calls };
}

try {
  // Full run: routing, rule reject, approve, style follow, escalation filed and reviewed by the verifier.
  const a = setup();
  const f = fake({
    'Fact one': answer({ verdict: 'approve' }),
    'Fact two': 'not json',
    '"notes":"new"': answer({ verdict: 'reject', reason: 'unrelated' }),
    'raw-sql': answer({ verdict: 'approve', follow: 'codebase' }),
    'verifier|needs file': answer({ verdict: 'approve' }),
    'needs file': answer({ verdict: 'plan_change', change: { addTargetFiles: ['b.ts'] } }),
    default: answer({ verdict: 'approve' }),
  });
  const out = await runReviews(a.root, { deps: { complete: f.complete } });
  const by = Object.fromEntries(out.map((o) => [o.ref, o]));
  assert.equal(f.calls.find((c) => c.kind === 'Fact one').role, 'architect');
  assert.equal(by['learn-01'].result, 'approved');
  assert.equal(by['learn-02'].result, 'held');
  assert.equal(by['learn-02'].reason, 'unclear-answer');
  assert.equal(by['learn-03'].result, 'rejected');
  assert.equal(f.calls.some((c) => c.kind === 'Scoped'), false);
  assert.equal(f.calls.find((c) => c.kind === '"notes":"new"').role, 'verifier');
  assert.equal(by['pc-01'].result, 'rejected');
  assert.equal(by['raw-sql'].result, 'approved');
  assert.equal(by['esc-01'].result, 'approved');

  const lessons = a.read('learnings.json').learnings;
  assert.equal(lessons[0].decider.kind, 'agent');
  assert.equal(lessons[0].decider.role, 'architect');
  assert.equal(lessons[1].status, 'proposed');
  assert.equal(lessons[1].review.held, true);
  assert.equal(lessons[2].decider.kind, 'rule');
  assert.equal(a.read('code_style.json').decisions[0].status, 'codebase');

  const changes = a.read('plan_changes.json').changes;
  const filed = changes.find((c) => c.id !== 'pc-01');
  assert.equal(filed.proposer.role, 'architect');
  assert.equal(filed.status, 'approved');
  assert.equal(filed.decider.role, 'verifier');
  const esc = a.read('escalation.json').escalations[0];
  assert.equal(esc.review.planChangeId, filed.id);
  assert.ok(a.read('master_plan.json').milestones[0].tasks[1].targetFiles.includes('b.ts'));

  const digest = listDigest(a.root).value.entries;
  const pcEntry = digest.find((e) => e.ref === filed.id);
  assert.equal(pcEntry.undo.status, 'available');
  assert.deepEqual(pcEntry.undo.before.targetFiles, ['a.ts']);
  assert.equal(digest.find((e) => e.ref === 'raw-sql').undo.before.applied, 'codebase');
  assert.ok(digest.find((e) => e.ref === 'learn-03'));
  assert.equal(digest.some((e) => e.ref === 'learn-02'), false);

  // A second run reviews only the retry holds again, and the same reply ends the same way.
  const retryHolds = out.filter((o) => o.result === 'held'
    && ['unclear-answer', 'reviewer-failed'].includes(o.reason)).map((o) => o.ref);
  const again = await runReviews(a.root, { deps: { complete: f.complete } });
  const reviewed = again.filter((o) => o.result !== 'skipped');
  assert.deepEqual(reviewed.map((o) => o.ref).sort(), retryHolds.sort());
  for (const o of reviewed) {
    assert.equal(o.result, 'held');
    assert.equal(o.reason, 'unclear-answer');
  }

  // Escalation without a recorded triage result: skipped by H8, nothing filed or held.
  const b = setup();
  const escs = b.read('escalation.json');
  delete escs.escalations[0].classification;
  fs.writeFileSync(path.join(b.root, '.ai', 'escalation.json'), JSON.stringify(escs));
  const fb = fake({ default: answer({ verdict: 'plan_change', change: { notes: 'resolved' } }) });
  const skipped = await runReviews(b.root, { kind: 'escalation', deps: { complete: fb.complete } });
  assert.equal(skipped[0].result, 'skipped');
  assert.equal(skipped[0].reason, 'H8');
  assert.equal(b.read('plan_changes.json').changes.length, 1);

  // Stop codes leave the rest untouched; timeouts hold and continue.
  const c = setup();
  const stop = fake({ default: new ProviderError('NO_CREDENTIALS', 'none') });
  const logs = [];
  const stopped = await runReviews(c.root, { deps: { complete: stop.complete, log: (m) => logs.push(m) } });
  assert.equal(stop.calls.length, 1);
  assert.ok(stopped.every((o) => o.result !== 'approved'));
  assert.match(logs.join('\n'), /No reviewer is available right now/);
  assert.equal(c.read('learnings.json').learnings[0].review, undefined);
  const slow = fake({ default: new ProviderError('TIMEOUT', 'slow') });
  const timed = await runReviews(c.root, { kind: 'lesson', deps: { complete: slow.complete } });
  assert.ok(timed.filter((o) => o.reason === 'reviewer-failed').length >= 2);

  // Dry run calls nothing and writes nothing; a held lock refuses a second run.
  const d = setup();
  const dry = fake({ default: answer({ verdict: 'approve' }) });
  const plan = await runReviews(d.root, { dryRun: true, deps: { complete: dry.complete } });
  assert.equal(dry.calls.length, 0);
  assert.equal(plan.find((o) => o.ref === 'learn-01').role, 'architect');
  assert.equal(d.read('learnings.json').learnings[0].status, 'proposed');
  // A running review is waited out with an injected sleep, then the waiting records are reviewed.
  const lock = path.join(d.root, '.nativ', 'review.lock');
  fs.mkdirSync(lock, { recursive: true });
  const waited = [];
  const sleeps = [];
  const free = fake({ default: answer({ verdict: 'approve' }) });
  const sleep = async (ms) => { sleeps.push(ms); fs.rmSync(lock, { recursive: true, force: true }); };
  const after = await runReviews(d.root, {
    ids: ['learn-01'], deps: { complete: free.complete, log: (m) => waited.push(m), sleep },
  });
  assert.match(waited[0], /Waiting/);
  assert.equal(sleeps.length, 1);
  assert.equal(after.length, 1);
  assert.equal(d.read('learnings.json').learnings[0].status, 'approved');

  // A lock past the stale limit does not make it wait.
  fs.mkdirSync(lock, { recursive: true });
  const old = new Date(Date.now() - 11 * 60 * 1000);
  fs.utimesSync(lock, old, old);
  const stale = await runReviews(d.root, {
    ids: ['learn-02'], deps: { complete: free.complete, sleep: async () => assert.fail('waited') },
  });
  assert.equal(stale.length, 1);

  // A lock that never frees gives up at the stale limit and reviews nothing.
  fs.rmSync(lock, { recursive: true, force: true });
  fs.mkdirSync(lock, { recursive: true });
  let clock = Date.now();
  const stuck = [];
  let busy;
  const never = await runReviews(d.root, {
    deps: {
      complete: free.complete, log: (m) => stuck.push(m), now: () => clock, onBusy: (w) => { busy = w; },
      sleep: async (ms) => { clock += ms * 100; },
    },
  });
  assert.deepEqual(never, []);
  assert.match(stuck.at(-1), /still running/);
  // The give-up names the records that still wait, so the command can say so.
  assert.ok(busy.some((w) => w.kind === 'lesson' && w.ref === 'learn-03'));
  console.log('test-review-run: ok');
} finally {
  for (const r of roots) fs.rmSync(r, { recursive: true, force: true });
}

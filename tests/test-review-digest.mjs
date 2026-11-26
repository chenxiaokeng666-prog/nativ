// Review digest store: append, list, markSeen, computed undo status, retention, unreadable file.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  appendDigest, listDigest, markSeen, markUndone, getDigestEntry, digestPath,
} from '../dist/core/review-digest.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-digest-'));
fs.mkdirSync(path.join(root, '.ai'));
const decider = { kind: 'rule', rule: 'attempts' };
const base = { kind: 'lesson', ref: 'l-1', summary: 'Approved', decision: 'approved', decider };
const DAY = 86_400_000;

try {
  const a = appendDigest(root, { ...base, undo: { before: { s: 1 }, restores: 'x' } });
  assert.equal(a.value.id, 'rd-001');
  assert.equal(a.value.undo.status, 'available');
  const b = appendDigest(root, { ...base, undo: { before: 'x'.repeat(9000) } });
  assert.equal(b.value.id, 'rd-002');
  assert.equal(b.value.undo.status, 'unavailable');
  assert.equal(appendDigest(root, base).value.undo.status, 'unavailable');

  assert.deepEqual(listDigest(root).value.entries.map((e) => e.id), ['rd-003', 'rd-002', 'rd-001']);
  assert.equal(listDigest(root).value.unread, 3);
  assert.equal(markSeen(root, ['rd-001'], 'me').value, 1);
  assert.equal(listDigest(root, { unread: true }).value.entries.length, 2);
  markUndone(root, 'rd-002', 'me');
  assert.equal(getDigestEntry(root, 'rd-002').value.undo.status, 'undone');
  assert.equal(listDigest(root).value.unread, 1);
  assert.equal(markSeen(root, 'all').value, 2);

  // Old entries: expired after 30 days, removed after 90 on the next write.
  const doc = JSON.parse(fs.readFileSync(digestPath(root), 'utf8'));
  doc.entries[0].at = new Date(Date.now() - 40 * DAY).toISOString();
  doc.entries[1].at = new Date(Date.now() - 100 * DAY).toISOString();
  fs.writeFileSync(digestPath(root), JSON.stringify(doc));
  assert.equal(getDigestEntry(root, 'rd-001').value.undo.status, 'expired');
  const c = appendDigest(root, base);
  assert.equal(c.value.id, 'rd-004');
  const ids = listDigest(root).value.entries.map((e) => e.id);
  assert.deepEqual(ids, ['rd-004', 'rd-003', 'rd-001']);

  fs.writeFileSync(digestPath(root), '{ nope');
  assert.equal(listDigest(root).code, 'DIGEST_UNREADABLE');
  assert.equal(appendDigest(root, base).code, 'DIGEST_UNREADABLE');
  assert.equal(fs.readFileSync(digestPath(root), 'utf8'), '{ nope');
  console.log('review-digest: ok');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

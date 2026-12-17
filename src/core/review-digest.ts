import fs from 'node:fs';
import path from 'node:path';
import { resolveState, statePath } from '../modules/state/index.js';
import { withFileLockSync, writeJsonAtomicSync } from './lock-manager.js';
import { parseJsonLoose } from './json-loose.js';
import { redactSecrets } from './redact.js';
import type { Decider } from './decider.js';
import { pmScore, renderPmSection, type PmDecision } from '../modules/insights/index.js';
import {
  loadLearnings, patternExists, renderRetireCandidates, retireCandidates,
} from '../modules/learning/index.js';

/** nativ · Review digest store (design/agent-approvals.md#digest). Its lock is always taken last. */

export type DigestKind = 'lesson' | 'plan_change' | 'style' | 'escalation' | 'task_add';
export type DigestDecision = 'approved' | 'rejected' | 'applied';
export type UndoStatus = 'available' | 'undone' | 'unavailable' | 'expired';

export interface DigestUndo {
  status: UndoStatus;
  before?: unknown;
  restores?: string;
  undoneAt?: string;
  undoneBy?: string;
}

export interface DigestEntry {
  id: string;
  at: string;
  kind: DigestKind;
  ref: string;
  taskId?: string;
  summary: string;
  decision: DigestDecision;
  decider: Decider;
  reason?: string;
  note?: string;
  undo: DigestUndo;
  seenAt?: string;
}

export type NewDigestEntry = Omit<DigestEntry, 'id' | 'at' | 'undo' | 'seenAt'> & {
  undo?: { before?: unknown; restores?: string };
};

export type DigestResult<T> = { ok: true; value: T } | { ok: false; code: string; error: string };

const DAY_MS = 86_400_000;
const UNDO_DAYS = 30;
const KEEP_DAYS = 90;
const MAX_BEFORE_BYTES = 8 * 1024;
const MAX_SUMMARY = 200;
const MAX_NOTE = 300;

export function digestPath(root: string): string {
  return statePath(resolveState(root), 'reviewDigest');
}

function unreadable(root: string): DigestResult<never> {
  const rel = path.relative(root, digestPath(root));
  const error = `${rel} cannot be read, so nothing was changed. Fix or move it.`;
  return { ok: false, code: 'DIGEST_UNREADABLE', error };
}

interface RawDigest { doc: Record<string, unknown>; entries: DigestEntry[]; corrupt: boolean }

function readRaw(root: string): RawDigest {
  const fresh = (corrupt = false): RawDigest => ({ doc: { version: '1.0.0' }, entries: [], corrupt });
  let raw: string;
  try {
    raw = fs.readFileSync(digestPath(root), 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return fresh();
    return fresh(true);
  }
  if (!raw.trim()) return fresh();
  try {
    const doc = parseJsonLoose<Record<string, unknown>>(raw);
    if (!doc || typeof doc !== 'object' || !Array.isArray(doc.entries)) return fresh(true);
    return { doc, entries: doc.entries as DigestEntry[], corrupt: false };
  } catch {
    return fresh(true);
  }
}

function nextId(entries: DigestEntry[]): string {
  const max = entries.reduce((m, e) => Math.max(m, Number(/^rd-(\d+)$/.exec(e.id)?.[1] ?? 0)), 0);
  return `rd-${String(max + 1).padStart(3, '0')}`;
}

function clean(text: string | undefined, max: number): string | undefined {
  if (!text) return undefined;
  return redactSecrets(text).replace(/[\r\n]+/g, ' ').trim().slice(0, max) || undefined;
}

function buildUndo(input: NewDigestEntry['undo']): DigestUndo {
  if (!input || input.before === undefined) return { status: 'unavailable' };
  const size = Buffer.byteLength(JSON.stringify(input.before));
  if (size > MAX_BEFORE_BYTES) return { status: 'unavailable', restores: input.restores };
  return { status: 'available', before: input.before, restores: input.restores };
}

function withStatus(e: DigestEntry, now: number): DigestEntry {
  if (e.undo.status !== 'available') return e;
  const age = now - Date.parse(e.at);
  return age > UNDO_DAYS * DAY_MS ? { ...e, undo: { ...e.undo, status: 'expired' } } : e;
}

function mutate<T>(root: string, fn: (d: RawDigest) => [T, boolean]): DigestResult<T> {
  const file = digestPath(root);
  return withFileLockSync(file, () => {
    const raw = readRaw(root);
    if (raw.corrupt) return unreadable(root);
    const [value, write] = fn(raw);
    if (write) {
      const now = Date.now();
      const entries = raw.entries.filter((e) => now - Date.parse(e.at) <= KEEP_DAYS * DAY_MS);
      const updatedAt = new Date(now).toISOString();
      writeJsonAtomicSync(file, { ...raw.doc, version: '1.0.0', updatedAt, entries });
    }
    return { ok: true as const, value };
  });
}

export function appendDigest(root: string, input: NewDigestEntry): DigestResult<DigestEntry> {
  return mutate(root, ({ entries }) => {
    const entry: DigestEntry = {
      id: nextId(entries),
      at: new Date().toISOString(),
      kind: input.kind,
      ref: input.ref,
      summary: clean(input.summary, MAX_SUMMARY) ?? '',
      decision: input.decision,
      decider: input.decider,
      undo: buildUndo(input.undo),
    };
    if (input.taskId) entry.taskId = input.taskId;
    if (input.reason) entry.reason = input.reason;
    const note = clean(input.note, MAX_NOTE);
    if (note) entry.note = note;
    entries.push(entry);
    return [entry, true];
  });
}

export function listDigest(
  root: string, f: { unread?: boolean; kind?: DigestKind } = {},
): DigestResult<{ entries: DigestEntry[]; unread: number }> {
  const { entries, corrupt } = readRaw(root);
  if (corrupt) return unreadable(root);
  const now = Date.now();
  const all = entries.map((e) => withStatus(e, now));
  const isUnread = (e: DigestEntry): boolean => !e.seenAt && e.undo.status !== 'undone';
  const shown = all.filter((e) => (!f.kind || e.kind === f.kind) && (!f.unread || isUnread(e)));
  // Newest first; ids rise with time, so they break ties inside one millisecond.
  shown.sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id.localeCompare(a.id));
  return { ok: true, value: { entries: shown, unread: all.filter(isUnread).length } };
}

/** PM decisions in the digest, oldest first, in the shape the PM score takes. */
export function pmDecisionsFromDigest(entries: DigestEntry[]): PmDecision[] {
  return entries
    .filter((e) => e.decider.kind === 'agent' && e.decider.role === 'pm')
    .reverse()
    .map((e) => ({
      kind: e.kind,
      approved: e.decision !== 'rejected',
      reason: e.reason,
      milestone: e.taskId,
      undone: e.undo.status === 'undone',
    }));
}

/** The daily digest section: rate, flags, score and the three latest PM decisions. */
export function pmDigestSection(root: string): string {
  const res = listDigest(root);
  if (!res.ok) return res.error;
  const decisions = pmDecisionsFromDigest(res.value.entries);
  const latest = res.value.entries
    .filter((e) => e.decider.kind === 'agent' && e.decider.role === 'pm')
    .slice(0, 3)
    .map((e) => `  - ${e.decision} ${e.kind}: ${e.summary}`);
  const retire = retireDigestSection(root);
  return [renderPmSection(pmScore(decisions)), ...latest, ...(retire ? [retire] : [])].join('\n');
}

/** Approved lessons with no gain or with all files gone; empty text when there are none. */
export function retireDigestSection(root: string): string {
  const lessons = loadLearnings(root).learnings;
  return renderRetireCandidates(retireCandidates(lessons, undefined, (p) => patternExists(root, p)));
}

export function getDigestEntry(root: string, id: string): DigestResult<DigestEntry | undefined> {
  const res = listDigest(root);
  if (!res.ok) return res;
  return { ok: true, value: res.value.entries.find((e) => e.id === id) };
}

export function markSeen(root: string, ids: string[] | 'all', by?: string): DigestResult<number> {
  return mutate(root, ({ entries }) => {
    const seenAt = new Date().toISOString();
    let count = 0;
    for (const e of entries) {
      if (e.seenAt || (ids !== 'all' && !ids.includes(e.id))) continue;
      e.seenAt = seenAt;
      count += 1;
    }
    return [count, count > 0];
  });
}

/** Marks an entry undone; the undo module has already restored the record. */
export function markUndone(root: string, id: string, by?: string): DigestResult<DigestEntry | undefined> {
  return mutate(root, ({ entries }) => {
    const entry = entries.find((e) => e.id === id);
    if (!entry) return [undefined, false];
    entry.undo = { ...entry.undo, status: 'undone', undoneAt: new Date().toISOString() };
    if (by) entry.undo.undoneBy = by;
    return [entry, true];
  });
}

// The one writer of escalation.json: every change runs under its file lock, replaced atomically.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { resolveState, statePath, withFileLock, withFileLockSync, writeJsonAtomicSync } from '../state/index.js';
import type { EscalationFile, EscalationRecord } from '../state/index.js';

/**
 * Parallel agents in separate worktrees share one `.ai/`, so every read-modify-write here holds
 * a file lock and replaces the file atomically.
 */

export function escalationPath(targetDir: string): string {
  return statePath(resolveState(targetDir), 'escalations');
}

function readJson<T>(file: string, fallback: T): T {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    // The lock helpers create an empty placeholder before the first write.
    return raw.trim() ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function loadEscalationFile(targetDir: string, projectName: string): EscalationFile {
  const empty: EscalationFile = {
    $schema: 'http://json-schema.org/draft-07/schema#',
    version: '1.0.0',
    projectName,
    lastUpdated: new Date().toISOString(),
    escalations: [],
  };
  const file = readJson<EscalationFile>(escalationPath(targetDir), empty);
  if (!Array.isArray(file.escalations)) file.escalations = [];
  return file;
}

export type EscalationIdStyle = 'sequential' | 'unique';

/**
 * Picks an id no existing record uses. `sequential` keeps the human-friendly `esc-NN` of
 * `nativ task escalate`; `unique` (circuit-breaker trips) adds random bits to a timestamp so two
 * trips in the same millisecond still get different ids.
 */
function nextEscalationId(existing: Set<string>, style: EscalationIdStyle): string {
  if (style === 'sequential') {
    const numbers = [...existing].map((id) => /^esc-(\d+)$/.exec(id)?.[1]).filter(Boolean).map(Number);
    let n = numbers.length ? Math.max(...numbers) + 1 : 1;
    while (existing.has(`esc-${String(n).padStart(2, '0')}`)) n++;
    return `esc-${String(n).padStart(2, '0')}`;
  }
  for (;;) {
    const id = `esc-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    if (!existing.has(id)) return id;
  }
}

/**
 * Appends an escalation under the file lock. The id is assigned inside the lock, so concurrent
 * writers can neither collide nor overwrite each other's records. Returns the id.
 */
export function appendEscalation(
  targetDir: string,
  build: (id: string) => EscalationRecord,
  options: { style: EscalationIdStyle; position?: 'first' | 'last'; projectName?: string },
): string {
  const file = escalationPath(targetDir);
  return withFileLockSync(file, () => {
    const data = loadEscalationFile(targetDir, options.projectName ?? path.basename(targetDir));
    const id = nextEscalationId(new Set(data.escalations.map((e) => e?.id).filter(Boolean)), options.style);
    const record = build(id);
    if (options.position === 'last') data.escalations.push(record);
    else data.escalations.unshift(record);
    data.lastUpdated = new Date().toISOString();
    writeJsonAtomicSync(file, data);
    return id;
  });
}

export interface EscalationHistoryEntry {
  id: string;
  type: string;
  status: 'resolved' | 'dismissed';
  summary: string;
  resolutionNotes?: string;
  resolvedAt?: string;
}

const HISTORY_TEXT_LIMIT = 400;

/** Plain single-line text: control characters could hide words in a terminal or a prompt. */
function clip(value: unknown): string {
  const text = String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').trim();
  return text.length > HISTORY_TEXT_LIMIT ? `${text.slice(0, HISTORY_TEXT_LIMIT)}...` : text;
}

const sortKey = (e: EscalationRecord): string => String(e.resolvedAt ?? e.timestamp ?? '');

/**
 * The closed escalations of one task, oldest first, so the worker who picks the task up again
 * learns how each gap was settled instead of raising it a second time.
 */
export function taskEscalationHistory(targetDir: string, taskId: string, limit = 3): EscalationHistoryEntry[] {
  const records = loadEscalationFile(targetDir, path.basename(targetDir)).escalations;
  return records
    .filter((e) => e && typeof e === 'object' && e.taskId === taskId)
    .filter((e) => e.status === 'resolved' || e.status === 'dismissed')
    .sort((a, b) => sortKey(a).localeCompare(sortKey(b)))
    .slice(-limit)
    .map((e) => ({
      id: clip(e.id),
      type: clip(e.type),
      status: e.status as 'resolved' | 'dismissed',
      summary: clip(e.summary),
      ...(e.resolutionNotes ? { resolutionNotes: clip(e.resolutionNotes) } : {}),
      ...(e.resolvedAt ? { resolvedAt: clip(e.resolvedAt) } : {}),
    }));
}

/**
 * Closes the pending escalations of a task that has just completed: the question was settled one way
 * or another, so it should not keep asking for a decision. Returns the ids it closed.
 */
export function closeEscalationsForTask(targetDir: string, taskId: string, note: string): string[] {
  const file = escalationPath(targetDir);
  if (!fs.existsSync(file)) return [];
  return withFileLockSync(file, () => {
    const data = loadEscalationFile(targetDir, path.basename(targetDir));
    const closed: string[] = [];
    for (const e of data.escalations) {
      if (!e || e.taskId !== taskId || (e.status && e.status !== 'pending_review')) continue;
      e.status = 'resolved';
      e.resolutionNotes = note;
      e.resolvedAt = new Date().toISOString();
      closed.push(e.id);
    }
    if (closed.length) {
      data.lastUpdated = new Date().toISOString();
      writeJsonAtomicSync(file, data);
    }
    return closed;
  });
}

// Sync so the review undo can nest the plan lock inside; a refusal from revert writes nothing.
export function undoEscalation(
  targetDir: string,
  id: string,
  revert: (record: Record<string, any>) => string | null,
): string | null {
  const file = escalationPath(targetDir);
  return withFileLockSync(file, () => {
    const doc = readLoose(file);
    if (!doc || !Array.isArray(doc.escalations)) {
      return `${path.basename(file)} cannot be read, so nothing was changed.`;
    }
    const rec = doc.escalations.find((r: Record<string, any>) => r.id === id);
    if (!rec) return `Escalation ${id} no longer exists.`;
    const refusal = revert(rec);
    if (refusal) return refusal;
    writeJsonAtomicSync(file, { ...doc, updatedAt: new Date().toISOString() });
    return null;
  });
}

function readLoose(file: string): Record<string, any> | null {
  try {
    // Windows editors may write a byte-order mark.
    const doc = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return doc && typeof doc === 'object' ? doc : null;
  } catch {
    return null;
  }
}

/** Text of the escalation file, or null when it cannot be read. */
export function readEscalationText(targetDir: string): string | null {
  try {
    return fs.readFileSync(escalationPath(targetDir), 'utf8');
  } catch {
    return null;
  }
}

/** Runs an async step holding the escalation lock, so one resolution runs at a time. */
export function withEscalationLock<T>(targetDir: string, fn: () => Promise<T>): Promise<T> {
  return withFileLock(escalationPath(targetDir), fn);
}

/** Replaces the whole file atomically; the caller holds the lock. */
export function writeEscalationDoc(targetDir: string, data: unknown): void {
  writeJsonAtomicSync(escalationPath(targetDir), data);
}

export interface EscalationDecision<R> {
  refusal?: string;
  value?: R;
  saved?: string;
}

/**
 * Resolves one record under the lock. `decide` gets the record and may refuse or change it; on
 * success the file is written and the previous bytes come back, for `restoreEscalationText`.
 */
export function resolveRecord<R>(
  targetDir: string,
  id: string,
  decide: (record: Record<string, any> | undefined) => { refusal: string } | { value: R },
): EscalationDecision<R> {
  const file = escalationPath(targetDir);
  if (!fs.existsSync(file)) return { refusal: 'No escalation file.' };
  return withFileLockSync(file, () => {
    const text = fs.readFileSync(file, 'utf8');
    const doc = JSON.parse(text.replace(/^\uFEFF/, ''));
    const record = doc?.escalations?.find((e: Record<string, any>) => e.id === id);
    const outcome = decide(record);
    if ('refusal' in outcome) return { refusal: outcome.refusal };
    writeJsonAtomicSync(file, { ...doc, lastUpdated: record?.resolvedAt ?? new Date().toISOString() });
    return { value: outcome.value, saved: text };
  });
}

/** Puts back bytes saved by `resolveRecord`, when a later step refused. */
export function restoreEscalationText(targetDir: string, text: string): void {
  fs.writeFileSync(escalationPath(targetDir), text);
}

/** Changes one record under the lock. False when the record does not exist. */
export function mutateRecord<T extends EscalationRecord>(
  targetDir: string,
  id: string,
  mutate: (record: T) => void,
): boolean {
  const file = escalationPath(targetDir);
  return withFileLockSync(file, () => {
    const data = loadEscalationFile(targetDir, path.basename(targetDir));
    const record = data.escalations.find((e) => e?.id === id) as T | undefined;
    if (!record) return false;
    mutate(record);
    data.lastUpdated = new Date().toISOString();
    writeJsonAtomicSync(file, data);
    return true;
  });
}

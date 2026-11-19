import path from 'node:path';
import pc from 'picocolors';
import { resolveMainRoot } from '../core/root-resolver.js';
import { refuseHeadless } from '../core/human-gate.js';
import { resolvePerson } from '../core/identity.js';
import { runReviews, type ReviewOutcome } from '../core/review/review-run.js';
import type { ReviewKind } from '../core/review/rubric.js';
import { undoDigestEntry } from '../core/review/undo.js';
import { listDigest, markSeen, type DigestEntry, type DigestKind } from '../core/review-digest.js';

const KINDS = ['lesson', 'plan_change', 'style', 'escalation'];
const DIGEST_KINDS = [...KINDS, 'task_add'];

function root(dir?: string): string {
  return resolveMainRoot(path.resolve(dir || process.cwd()));
}

function fail(message: string): void {
  console.error(pc.red(`✖ ${message}`));
  process.exitCode = 1;
}

function outcomeLine(o: ReviewOutcome): string {
  const why = o.reason ? ` - ${o.reason}` : '';
  return `  ${o.result.padEnd(9)} ${o.kind} ${o.ref}${why}`;
}

export interface ReviewCliOptions { kind?: string; max?: string; dryRun?: boolean; json?: boolean }

/** Runs agent reviews of pending proposals; the verdict comes only from the reviewer. */
export async function runReview(ids: string[], dir?: string, options: ReviewCliOptions = {}) {
  if (options.kind && !KINDS.includes(options.kind)) {
    fail(`Unknown kind "${options.kind}". Valid kinds: ${KINDS.join(', ')}.`);
    return;
  }
  const max = options.max === undefined ? undefined : Number(options.max);
  if (max !== undefined && (!Number.isInteger(max) || max < 1)) {
    fail('--max must be a positive whole number.');
    return;
  }
  const log = (m: string) => console.error(pc.dim(`  ${m}`));
  const outcomes = await runReviews(root(dir), {
    ids: ids.length ? ids : undefined,
    kind: options.kind as ReviewKind | undefined,
    max,
    dryRun: options.dryRun,
    deps: { log },
  });
  if (options.json) {
    console.log(JSON.stringify(outcomes, null, 2));
    return;
  }
  if (!outcomes.length) console.log(pc.dim('  Nothing to review.'));
  for (const o of outcomes) console.log(outcomeLine(o));
}

function entryLine(e: DigestEntry): string {
  const mark = e.seenAt ? ' ' : '*';
  return `${mark} ${e.id}  ${e.kind.padEnd(11)} ${e.decision.padEnd(8)} ${e.summary}`;
}

export interface DigestCliOptions { unread?: boolean; kind?: string; json?: boolean }

export function runDigestList(dir?: string, options: DigestCliOptions = {}) {
  if (options.kind && !DIGEST_KINDS.includes(options.kind)) {
    fail(`Unknown kind "${options.kind}". Valid kinds: ${DIGEST_KINDS.join(', ')}.`);
    return;
  }
  const res = listDigest(root(dir), { unread: options.unread, kind: options.kind as DigestKind | undefined });
  if (!res.ok) {
    fail(res.error);
    return;
  }
  if (options.json) {
    console.log(JSON.stringify(res.value, null, 2));
    return;
  }
  if (!res.value.entries.length) console.log(pc.dim('  The digest is empty.'));
  for (const e of res.value.entries) console.log(entryLine(e));
  console.log(pc.dim(`  ${res.value.unread} unread`));
}

export function runDigestSeen(ids: string[], dir?: string, options: { all?: boolean } = {}) {
  if (refuseHeadless('nativ digest seen')) return;
  if (!options.all && !ids.length) {
    fail('Give entry ids or --all.');
    return;
  }
  const r = root(dir);
  const res = markSeen(r, options.all ? 'all' : ids, resolvePerson(r));
  if (!res.ok) {
    fail(res.error);
    return;
  }
  console.log(`  Marked ${res.value} entries as seen.`);
}

export function runDigestUndo(id: string, dir?: string) {
  if (refuseHeadless('nativ digest undo')) return;
  const r = root(dir);
  const res = undoDigestEntry(r, id, resolvePerson(r));
  if (!res.ok) {
    fail(res.error);
    return;
  }
  console.log(`  Undid ${res.value.kind} ${res.value.ref}.`);
}

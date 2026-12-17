import path from 'node:path';
import pc from 'picocolors';
import { proposeLesson } from '../modules/app/index.js';
import { resolveMainRoot } from '../core/root-resolver.js';
import { confirm, refuseHeadless, PROPOSE_NOTE, REVIEW_HINT } from '../core/human-gate.js';
import { resolvePerson } from '../core/identity.js';
import { patternExists, retireCandidates } from '../modules/learning/index.js';
import {
  LEARNING_STATUSES,
  decideLearning,
  listLearnings,
  loadLearnings,
  lessonContent,
  type Learning,
  type LearningDecision,
  type LearningStatus,
} from '../core/learnings.js';

export interface LearnProposeOptions {
  role?: string;
  files?: string;
  task?: string;
  details?: string;
  by?: string;
  json?: boolean;
}

function rootOf(targetDirArg?: string): string {
  return resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
}

function fail(message: string): void {
  console.error(pc.red(`✖ ${message}`));
  process.exitCode = 1;
}

function headline(item: Learning): string {
  return `${pc.bold(item.id)} ${pc.dim(`[${item.status}]`)} ${item.insight}`;
}

/** Everything a worker would receive, so the human approves exactly that. */
function fullText(item: Learning): string[] {
  const lines = [headline(item)];
  if (item.details) lines.push(...item.details.split('\n').map((l) => pc.white(`    ${l}`)));
  const scope = [
    item.role ? `role ${item.role}` : 'every role',
    item.files?.length ? `files ${item.files.join(', ')}` : 'any file',
  ];
  lines.push(pc.dim(`    for ${scope.join('; ')}${item.proposedBy ? `; proposed by ${item.proposedBy}` : ''}`));
  if (item.decidedBy) lines.push(pc.dim(`    decided by ${item.decidedBy}`));
  return lines;
}

export async function runLearnPropose(insight: string, targetDirArg?: string, options: LearnProposeOptions = {}) {
  const res = proposeLesson({
    dir: targetDirArg,
    insight,
    details: options.details,
    role: options.role,
    files: options.files?.split(','),
    taskId: options.task,
    proposedBy: options.by ?? process.env.NATIV_ROLE,
  });
  if (!res.ok) {
    fail(res.reason);
    return;
  }
  const item = res.learning;
  if (options.json) {
    console.log(JSON.stringify(item, null, 2));
    return;
  }
  console.log(pc.green('\n✔ Proposed'));
  for (const line of fullText(item)) console.log(`  ${line}`);
  console.log(pc.dim(`  ${PROPOSE_NOTE}\n`));
}

export async function runLearnDecide(
  id: string,
  decision: LearningDecision,
  targetDirArg?: string,
  options: { note?: string; yes?: boolean } = {},
) {
  const command = `nativ learn ${decision === 'approved' ? 'approve' : 'reject'}`;
  if (refuseHeadless(command, REVIEW_HINT)) return;
  const root = rootOf(targetDirArg);
  const current = loadLearnings(root).learnings.find((l) => l.id === id);
  if (!current) {
    fail(`No learning ${id}.`);
    return;
  }
  console.log('');
  for (const line of fullText(current)) console.log(`  ${line}`);
  const verb = decision === 'approved' ? 'Approve' : 'Reject';
  if (!options.yes && !(await confirm(`\n  ${verb} ${id}? [y/N] `))) {
    console.log(pc.dim('  Nothing changed.\n'));
    return;
  }
  let result: Learning | string;
  try {
    result = decideLearning(root, id, decision, options.note, lessonContent(current), resolvePerson(root));
  } catch (err: any) {
    fail(err.message);
    return;
  }
  if (typeof result === 'string') {
    fail(result);
    return;
  }
  const after = decision === 'approved'
    ? 'Workers whose task matches its scope will now see it.'
    : 'It stays on record.';
  console.log(pc.green(`\n✔ ${headline(result)}`));
  console.log(pc.dim(`  ${after}\n`));
}

/** Owner only. Retiring is not in the review digest, so it has no digest undo. */
export async function runLearnRetire(id: string, targetDirArg?: string, options: { note?: string } = {}) {
  if (refuseHeadless('nativ learn retire', REVIEW_HINT)) return;
  const root = rootOf(targetDirArg);
  const current = loadLearnings(root).learnings.find((l) => l.id === id);
  if (!current) {
    fail(`No learning ${id}.`);
    return;
  }
  if (current.status !== 'approved') {
    fail(`${id} is ${current.status}; only an approved lesson can be retired.`);
    return;
  }
  let result: Learning | string;
  try {
    result = decideLearning(root, id, 'retired', options.note, lessonContent(current), resolvePerson(root));
  } catch (err: any) {
    fail(err.message);
    return;
  }
  if (typeof result === 'string') {
    fail(result);
    return;
  }
  console.log(pc.green(`\n✔ ${headline(result)}`));
  console.log(pc.dim('  Tasks no longer carry it; it stays listed. No digest undo: approve it again to restore.\n'));
}

export async function runLearnList(
  targetDirArg?: string,
  options: { status?: string; role?: string; json?: boolean } = {},
) {
  if (options.status && !(LEARNING_STATUSES as readonly string[]).includes(options.status)) {
    fail(`Unknown status "${options.status}". Use one of: ${LEARNING_STATUSES.join(', ')}.`);
    return;
  }
  const status = options.status as LearningStatus | undefined;
  const items = listLearnings(rootOf(targetDirArg), { status, role: options.role });
  if (options.json) {
    console.log(JSON.stringify(items, null, 2));
    return;
  }
  if (!items.length) {
    console.log(pc.dim('\nNo learnings match.\n'));
    return;
  }
  console.log('');
  for (const item of items) for (const line of fullText(item)) console.log(`  ${line}`);
  printWaiting(items);
  printRetire(rootOf(targetDirArg), items);
  console.log('');
}

function printRetire(root: string, items: Learning[]): void {
  const found = retireCandidates(items, undefined, (p) => patternExists(root, p));
  if (!found.length) return;
  console.log('');
  for (const c of found) {
    console.log(pc.yellow(`  ${c.id} may be retired (${c.reason}: ${c.detail}): nativ learn retire ${c.id}`));
  }
}

/** Unreviewed lessons wait for nativ review; held ones skip it, so only the owner can decide them. */
function printWaiting(items: Learning[]): void {
  const proposed = items.filter((i) => i.status === 'proposed');
  const waiting = proposed.filter((i) => !i.review).length;
  const held = proposed.filter((i) => i.review?.held).map((i) => `nativ learn approve ${i.id}`);
  if (waiting || held.length) console.log('');
  if (waiting) console.log(pc.yellow(`  ${waiting} waiting for review: nativ review`));
  if (held.length) console.log(pc.yellow(`  ${held.length} held for you: ${held.join('; ')}`));
}

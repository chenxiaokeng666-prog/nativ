import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { resolveMainRoot } from '../core/root-resolver.js';
import { readEvents } from '../core/activity/event-log.js';
import type { FindingAnswerData } from '../modules/insights/index.js';
import { planStore } from '../modules/plan/index.js';
import { resolveState, statePath } from '../modules/state/index.js';
import type { MasterPlanTask } from '../modules/state/index.js';
import { addFinding, addVerdict, answerFinding, FINDING_KINDS, FINDING_SEVERITIES } from '../modules/app/index.js';

export { FINDING_KINDS, FINDING_SEVERITIES };

export interface FindingAddOptions {
  kind?: string;
  severity?: string;
  file?: string;
}

export interface FindingListOptions {
  task?: string;
  json?: boolean;
}

function fail(message: string): void {
  console.error(pc.red(`✖ ${message}`));
  process.exitCode = 1;
}

function rootOf(targetDirArg?: string): string {
  return resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
}

export function runFindingAdd(taskId: string, targetDirArg?: string, options: FindingAddOptions = {}) {
  const res = addFinding({ dir: targetDirArg, taskId, ...options });
  if (!res.ok) return fail(res.reason);
  console.log(res.id);
}

export interface FindingAnswerOptions {
  as?: string;
  reasonKind?: string;
}

export function runFindingAnswer(
  findingId: string,
  targetDirArg?: string,
  options: FindingAnswerOptions = {},
) {
  const res = answerFinding({ dir: targetDirArg, findingId, ...options });
  if (!res.ok) return fail(res.reason);
  console.log(`Finding ${res.id} ${options.as} (${options.reasonKind})`);
}

function readArchivedTasks(root: string, milestoneId: string): MasterPlanTask[] {
  const file = path.join(statePath(resolveState(root), 'archiveDir'), `${milestoneId}.json`);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  return saved.tasks ?? [];
}

// Completed tasks, live and archived, with the text that may name a finding.
function completedTasks(root: string): MasterPlanTask[] {
  const plan = planStore.readPlan(root);
  if (!plan) return [];
  const done: MasterPlanTask[] = [];
  for (const milestone of plan.milestones) {
    const tasks = milestone.archived ? readArchivedTasks(root, milestone.id) : milestone.tasks;
    done.push(...tasks.filter((t) => t.status === 'completed'));
  }
  return done;
}

function fixTaskOf(findingId: string, tasks: MasterPlanTask[]): string | undefined {
  const named = new RegExp(`finding\\s+${findingId}\\b`, 'i');
  return tasks.find((t) => named.test(`${t.description ?? ''}\n${t.notes ?? ''}`))?.id;
}

export function runFindingList(targetDirArg?: string, options: FindingListOptions = {}) {
  const events = readEvents(rootOf(targetDirArg)).events;
  const answers = new Map<string, FindingAnswerData>();
  for (const e of events) {
    if (e.kind === 'finding-answer') answers.set(e.data.id, e.data);
  }
  const found = events.flatMap((e) =>
    e.kind === 'finding' && (!options.task || e.task?.id === options.task) ? [e] : [],
  );
  const root = rootOf(targetDirArg);
  let done: MasterPlanTask[] = [];
  try {
    done = completedTasks(root);
  } catch (err: any) {
    return fail(`The plan or an archive cannot be read: ${err.message}`);
  }
  const stated = found.map((e) => {
    const answer = answers.get(e.data.id);
    const state = answer?.outcome ?? 'open';
    const fixedBy = answer || state !== 'open' ? undefined : fixTaskOf(e.data.id, done);
    return { ...e, state, reasonKind: answer?.reasonKind, ...(fixedBy && { fixedBy }) };
  });
  if (options.json) {
    console.log(JSON.stringify(stated, null, 2));
    return;
  }
  for (const e of stated) {
    const where = e.data.path ? ` ${e.data.path}` : '';
    const reason = e.reasonKind ? ` ${e.reasonKind}` : '';
    const head = `${e.data.id} ${e.task?.id ?? '-'} ${e.data.severity} ${e.data.kind}`;
    const fixed = e.fixedBy ? ` fixed-by:${e.fixedBy}` : '';
    console.log(`${head} ${e.state}${reason}${fixed}${where}`);
  }
  const awaiting = stated.filter((e) => e.fixedBy).length;
  if (awaiting === 0) return;
  console.log(`${awaiting} open finding(s) have a completed fix task; answer each with nativ finding answer.`);
}

export function runVerdict(taskId: string, targetDirArg?: string, options: { result?: string } = {}) {
  const res = addVerdict({ dir: targetDirArg, taskId, result: options.result });
  if (!res.ok) return fail(res.reason);
  const { high, medium, low } = res.data.findings;
  const counts = `${high} high, ${medium} medium, ${low} low`;
  console.log(`Verdict ${res.data.result} recorded for [${taskId}] (findings: ${counts})`);
}

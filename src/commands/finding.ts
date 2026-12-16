import path from 'node:path';
import pc from 'picocolors';
import { resolveMainRoot } from '../core/root-resolver.js';
import { readEvents } from '../core/activity/event-log.js';
import type { FindingData } from '../modules/insights/index.js';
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

export function runFindingList(targetDirArg?: string, options: FindingListOptions = {}) {
  const events = readEvents(rootOf(targetDirArg)).events;
  const answers = new Map<string, NonNullable<FindingData['answer']>>();
  for (const e of events) {
    if (e.kind === 'finding' && e.data.answer) answers.set(e.data.id, e.data.answer);
  }
  const found = events.flatMap((e) =>
    e.kind === 'finding' && !e.data.answer && (!options.task || e.task?.id === options.task) ? [e] : [],
  );
  const stated = found.map((e) => {
    const answer = answers.get(e.data.id);
    return { ...e, state: answer?.outcome ?? 'open', reasonKind: answer?.reasonKind };
  });
  if (options.json) {
    console.log(JSON.stringify(stated, null, 2));
    return;
  }
  for (const e of stated) {
    const where = e.data.path ? ` ${e.data.path}` : '';
    const reason = e.reasonKind ? ` ${e.reasonKind}` : '';
    const head = `${e.data.id} ${e.task?.id ?? '-'} ${e.data.severity} ${e.data.kind}`;
    console.log(`${head} ${e.state}${reason}${where}`);
  }
}

export function runVerdict(taskId: string, targetDirArg?: string, options: { result?: string } = {}) {
  const res = addVerdict({ dir: targetDirArg, taskId, result: options.result });
  if (!res.ok) return fail(res.reason);
  const { high, medium, low } = res.data.findings;
  console.log(`Verdict ${res.data.result} recorded for [${taskId}] (findings: ${high} high, ${medium} medium, ${low} low)`);
}

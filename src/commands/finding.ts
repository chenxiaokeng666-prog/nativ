import path from 'node:path';
import pc from 'picocolors';
import { resolveMainRoot } from '../core/root-resolver.js';
import { readEvents } from '../core/activity/event-log.js';
import { addFinding, addVerdict, FINDING_KINDS, FINDING_SEVERITIES } from '../modules/app/index.js';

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

export function runFindingList(targetDirArg?: string, options: FindingListOptions = {}) {
  const found = readEvents(rootOf(targetDirArg)).events.flatMap((e) =>
    e.kind === 'finding' && (!options.task || e.task?.id === options.task) ? [e] : [],
  );
  if (options.json) {
    console.log(JSON.stringify(found, null, 2));
    return;
  }
  for (const e of found) {
    const where = e.data.path ? ` ${e.data.path}` : '';
    console.log(`${e.data.id} ${e.task?.id ?? '-'} ${e.data.severity} ${e.data.kind}${where}`);
  }
}

export function runVerdict(taskId: string, targetDirArg?: string, options: { result?: string } = {}) {
  const res = addVerdict({ dir: targetDirArg, taskId, result: options.result });
  if (!res.ok) return fail(res.reason);
  const { high, medium, low } = res.data.findings;
  console.log(`Verdict ${res.data.result} recorded for [${taskId}] (findings: ${high} high, ${medium} medium, ${low} low)`);
}

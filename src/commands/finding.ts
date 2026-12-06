import { resolveState, statePath } from '../modules/state/index.js';
import crypto from 'node:crypto';
import path from 'node:path';
import pc from 'picocolors';
import { resolveMainRoot } from '../core/root-resolver.js';
import { loadPlan } from '../core/lock-manager.js';
import { appendEvent, readEvents } from '../core/activity/event-log.js';
import { EVENT_LOG_VERSION, type FindingData } from '../core/activity/event-types.js';

export const FINDING_KINDS = [
  'defect', 'missed-criteria', 'contract', 'test-gap', 'security', 'style',
  'harness-gap',
] as const;
export const FINDING_SEVERITIES = ['high', 'medium', 'low'] as const;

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

function taskExists(root: string, taskId: string): boolean {
  const plan = loadPlan(statePath(resolveState(root), 'plan'));
  if (!plan) return false;
  return plan.milestones.some(
    (m) => m.tasks.some((t) => t.id === taskId) || m.archived?.taskIds.includes(taskId),
  );
}

export function runFindingAdd(taskId: string, targetDirArg?: string, options: FindingAddOptions = {}) {
  const root = rootOf(targetDirArg);
  const { kind, severity, file } = options;
  if (!FINDING_KINDS.includes(kind as any)) {
    return fail(`Unknown kind "${kind}". Use one of: ${FINDING_KINDS.join(', ')}`);
  }
  if (!FINDING_SEVERITIES.includes(severity as any)) {
    return fail(`Unknown severity "${severity}". Use one of: ${FINDING_SEVERITIES.join(', ')}`);
  }
  if (!taskExists(root, taskId)) return fail(`Task [${taskId}] not found in the plan or its archives`);
  const id = `f-${crypto.randomBytes(3).toString('hex')}`;
  const data = { id, kind, severity, ...(file ? { path: file } : {}) } as FindingData;
  const lane = `cli:${process.env.NATIV_AGENT_ID || 'terminal'}`;
  appendEvent(root, {
    v: EVENT_LOG_VERSION,
    at: new Date().toISOString(),
    src: 'cli',
    lane: { id: lane },
    task: { id: taskId, via: 'command' },
    kind: 'finding',
    data,
  });
  console.log(id);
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

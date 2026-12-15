// Finding use cases: file one finding against a task, and record the verifier's verdict. No free text is stored.
import crypto from 'node:crypto';
import path from 'node:path';
import { loadPlan, resolveMainRoot, resolveState, statePath } from '../modules/state/index.js';
import { appendEvent, EVENT_LOG_VERSION, readEvents } from '../modules/insights/index.js';
import type { FindingData, VerdictData } from '../modules/insights/index.js';
import { refused, type Refused } from './task-shared.js';

export const FINDING_KINDS = [
  'defect', 'missed-criteria', 'contract', 'test-gap', 'security', 'style',
  'harness-gap',
] as const;
export const FINDING_SEVERITIES = ['high', 'medium', 'low'] as const;

export interface FindingInput {
  dir?: string;
  taskId: string;
  kind?: string;
  severity?: string;
  file?: string;
}

export type FindingResult = { ok: true; id: string } | Refused;

function taskExists(root: string, taskId: string): boolean {
  const plan = loadPlan(statePath(resolveState(root), 'plan'));
  if (!plan) return false;
  return plan.milestones.some(
    (m) => m.tasks.some((t) => t.id === taskId) || m.archived?.taskIds.includes(taskId),
  );
}

export function addFinding(input: FindingInput): FindingResult {
  const root = resolveMainRoot(path.resolve(input.dir || process.cwd()));
  const { taskId, kind, severity, file } = input;
  if (!FINDING_KINDS.includes(kind as any)) {
    return refused('bad_kind', `Unknown kind "${kind}". Use one of: ${FINDING_KINDS.join(', ')}`);
  }
  if (!FINDING_SEVERITIES.includes(severity as any)) {
    return refused('bad_severity', `Unknown severity "${severity}". Use one of: ${FINDING_SEVERITIES.join(', ')}`);
  }
  if (!taskExists(root, taskId)) {
    return refused('not_found', `Task [${taskId}] not found in the plan or its archives`);
  }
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
  return { ok: true, id };
}

export const VERDICT_RESULTS = ['pass', 'fail'] as const;

export interface VerdictInput {
  dir?: string;
  taskId: string;
  result?: string;
}

export type VerdictResult = { ok: true; data: VerdictData } | Refused;

/** Findings filed for the task since its latest `task complete`, by severity. */
function roundFindings(root: string, taskId: string): VerdictData['findings'] {
  const counts = { high: 0, medium: 0, low: 0 };
  for (const e of readEvents(root).events) {
    if (e.task?.id !== taskId) continue;
    if (e.kind === 'task' && e.data.action === 'complete') {
      counts.high = 0;
      counts.medium = 0;
      counts.low = 0;
    } else if (e.kind === 'finding' && e.data.severity in counts) {
      counts[e.data.severity]++;
    }
  }
  return counts;
}

/**
 * Records the verifier's verdict on a task. A fail must point at filed findings, so it is refused
 * until at least one finding was filed since the task last completed. No free text is stored.
 */
export function addVerdict(input: VerdictInput): VerdictResult {
  const root = resolveMainRoot(path.resolve(input.dir || process.cwd()));
  const { taskId, result } = input;
  if (!VERDICT_RESULTS.includes(result as any)) {
    return refused('bad_result', `Unknown result "${result}". Use pass or fail.`);
  }
  if (!taskExists(root, taskId)) {
    return refused('not_found', `Task [${taskId}] not found in the plan or its archives`);
  }
  const findings = roundFindings(root, taskId);
  if (result === 'fail' && findings.high + findings.medium + findings.low === 0) {
    return refused('no_findings', `File each defect first with nativ finding add ${taskId}; a fail verdict `
      + 'counts the findings filed since the task last completed.');
  }
  const data: VerdictData = { result: result as VerdictData['result'], findings };
  appendEvent(root, {
    v: EVENT_LOG_VERSION,
    at: new Date().toISOString(),
    src: 'cli',
    lane: { id: `cli:${process.env.NATIV_AGENT_ID || 'terminal'}` },
    task: { id: taskId, via: 'command' },
    kind: 'verdict',
    data,
  });
  return { ok: true, data };
}

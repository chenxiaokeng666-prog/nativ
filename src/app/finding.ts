// Finding use case: file one finding against a task. No free text is stored.
import crypto from 'node:crypto';
import path from 'node:path';
import { loadPlan, resolveMainRoot, resolveState, statePath } from '../modules/state/index.js';
import { appendEvent, EVENT_LOG_VERSION } from '../modules/insights/index.js';
import type { FindingData } from '../modules/insights/index.js';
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

// Milestone use cases: activate, archive, restore. They return data, never print or exit.
import {
  archiveMilestones, restoreMilestone, ArchiveRefusal,
} from '../modules/gate/index.js';
import type { ArchiveResult, RestoreResult } from '../modules/gate/index.js';
import { refused, editPlan, type Refused } from './task-shared.js';

export type ActivateResult = { ok: true; id: string; name: string } | Refused;
export type ArchiveOutcome = ({ ok: true } & ArchiveResult) | Refused;
export type RestoreOutcome = ({ ok: true } & RestoreResult) | Refused;

export async function activateMilestone(input: { root: string; id: string }): Promise<ActivateResult> {
  const wanted = input.id.trim();
  let result = null as ActivateResult | null;
  await editPlan(input.root, (plan, ctx) => {
    const target = plan.milestones.find((m) => m.id === wanted);
    const problem = !target ? `Milestone "${wanted}" was not found.` : closedReason(target);
    if (!target || problem) {
      ctx.abort();
      result = refused(target ? 'closed' : 'not_found', problem ?? '');
      return;
    }
    plan.activeMilestoneId = target.id;
    plan.overallStatus = 'in_progress';
    result = { ok: true, id: target.id, name: target.name };
  });
  return result ?? refused('no_plan', 'The plan could not be edited.');
}

function closedReason(m: { id: string; archived?: unknown; status: string }): string | null {
  if (m.archived) return `Milestone ${m.id} is archived. Restore it first with: nativ milestone restore ${m.id}`;
  if (m.status === 'completed') return `Milestone ${m.id} is already completed, so it cannot be activated.`;
  return null;
}

export interface ArchiveInput {
  root: string;
  ids: string[];
  summary?: string;
  summaries?: Record<string, string>;
  check?: string;
  timeout?: number;
}

function pickSummaries(input: ArchiveInput): Record<string, string> {
  if (input.summary !== undefined && input.summaries) {
    throw new ArchiveRefusal('Use --summary or --summaries, not both.');
  }
  if (input.summaries) return input.summaries;
  if (input.summary === undefined) return {};
  if (input.ids.length > 1) throw new ArchiveRefusal('Several milestones need --summaries <file.json>.');
  return { [input.ids[0]]: input.summary };
}

/** A suite timeout is a success result with timedOut set: nothing moved. */
export async function archiveMilestone(input: ArchiveInput): Promise<ArchiveOutcome> {
  try {
    const summaries = pickSummaries(input);
    const result = await archiveMilestones(input.root, {
      ids: input.ids, summaries, check: input.check, timeout: input.timeout,
    });
    return { ok: true, ...result };
  } catch (err) {
    if (err instanceof ArchiveRefusal) return refused('refused', err.message);
    throw err;
  }
}

export async function restoreArchivedMilestone(input: { root: string; id: string }): Promise<RestoreOutcome> {
  try {
    return { ok: true, ...(await restoreMilestone(input.root, input.id)) };
  } catch (err) {
    if (err instanceof ArchiveRefusal) return refused('refused', err.message);
    throw err;
  }
}

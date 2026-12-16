// Milestone use cases: activate, archive, restore. They return data, never print or exit.
import fs from 'node:fs';
import {
  archiveMilestones, restoreMilestone, ArchiveRefusal, formatDuration,
} from '../modules/gate/index.js';
import type { ArchiveResult, RestoreResult, VerifyTimeout } from '../modules/gate/index.js';
import { refused, editPlan, type Refused } from './task-shared.js';
import type { Rendered, TextLine } from './task-text.js';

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
  summariesFile?: string;
  check?: string;
  timeout?: number;
  onJob?: (id: string) => void;
}

function readSummaries(file: string): Record<string, string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err: any) {
    throw new ArchiveRefusal(`--summaries file cannot be read (${err?.message}).`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ArchiveRefusal('--summaries file must be a JSON object of milestone id to summary.');
  }
  return parsed as Record<string, string>;
}

function pickSummaries(input: ArchiveInput): Record<string, string> {
  if (input.summary !== undefined && (input.summaries || input.summariesFile)) {
    throw new ArchiveRefusal('Use --summary or --summaries, not both.');
  }
  if (input.summariesFile) return readSummaries(input.summariesFile);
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
    }, { onJob: input.onJob });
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

const line = (text: string, err = false): TextLine => (err ? { text, err } : { text });

function timeoutText(limit: VerifyTimeout): string {
  const took = formatDuration(limit.ms);
  return `Not archived: the suite timed out after ${took} (limit from ${limit.source}). `
    + 'Nothing changed; run it again.';
}

/** Plain lines for an archive outcome; a suite timeout is not a failure. */
export function renderArchive(out: ArchiveOutcome): Rendered {
  if (!out.ok) return { lines: [line(`✖ ${out.reason}`, true)], failed: true };
  if (out.timedOut) return { lines: [line(timeoutText(out.timedOut))], failed: false };
  const lines = out.archived.map((m) => line(`✔ Archived [${m.id}]: ${m.taskCount} tasks moved to ${m.file}`));
  const stillActive = !out.archived.some((m) => m.id === out.activeMilestoneId);
  if (stillActive) lines.push(line(`  Active milestone: ${out.activeMilestoneId}`));
  out.warnings.forEach((w) => lines.push(line(`⚠ ${w}`)));
  return { lines, failed: false };
}

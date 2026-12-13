import fs from 'node:fs';
import path from 'node:path';
import { statePath, resolveState } from '../modules/state/index.js';
import { loadPlan } from '../core/lock-manager.js';
import { appendDigest, type NewDigestEntry } from '../core/review-digest.js';
import { archiveMilestones, type ArchiveRequest, type ArchiveResult } from '../core/milestone-archive.js';
import { runTaskAdd } from '../commands/task/task-add.js';
import type { ProposedTask } from './milestone-check.js';

export const ARCHIVE_RETRY_MS = 5 * 60_000;

export interface MilestoneTask { id: string; title: string; assignedSubagent: string }

export interface FinishDeps {
  tasks: (root: string, milestoneId: string) => MilestoneTask[];
  addTask: (root: string, milestoneId: string, task: ProposedTask) => Promise<string | null>;
  digest: (root: string, entry: NewDigestEntry) => void;
  archive: (root: string, request: ArchiveRequest) => Promise<ArchiveResult>;
  sleep: (ms: number) => Promise<void>;
  notify: (message: string) => void;
}

export type DocumenterOutcome =
  | { status: 'added'; taskId: string }
  | { status: 'planned'; taskId: string }
  | { status: 'skipped'; reason: string };

/** Files the documenter may edit: the configured list, else README, CHANGELOG and docs/. */
export function docTargets(root: string, docFiles?: string[]): string[] {
  if (docFiles?.length) return docFiles;
  return ['README.md', 'CHANGELOG.md', 'docs/'].filter((f) => fs.existsSync(path.join(root, f)));
}

export function documenterTask(
  milestoneName: string, tasks: MilestoneTask[], targets: string[],
): ProposedTask {
  return {
    title: `Document ${milestoneName}`,
    description: tasks.map((t) => `${t.id}: ${t.title}`).join('\n'),
    assignedSubagent: 'documenter',
    targetFiles: targets,
    verificationCommand: `nativ check docs ${targets.join(' ')}`,
    acceptanceCriteria: ['The docs describe what this milestone changed'],
    complexity: 'simple',
  };
}

export interface DocumenterOptions {
  root: string;
  milestoneId: string;
  milestoneName: string;
  docFiles?: string[];
}

/** After a passing check: release the planned documenter task, or add one. */
export async function documenterStep(
  o: DocumenterOptions, deps: FinishDeps,
): Promise<DocumenterOutcome> {
  const tasks = deps.tasks(o.root, o.milestoneId);
  const planned = tasks.find((t) => t.assignedSubagent === 'documenter');
  if (planned) return { status: 'planned', taskId: planned.id };
  const targets = docTargets(o.root, o.docFiles);
  if (!targets.length) return { status: 'skipped', reason: 'no documentation files' };
  const task = documenterTask(o.milestoneName, tasks, targets);
  const id = await deps.addTask(o.root, o.milestoneId, task);
  if (!id) return { status: 'skipped', reason: 'the task was not added' };
  deps.digest(o.root, {
    kind: 'task_add', ref: id, taskId: id, decision: 'applied',
    summary: `Documenter task for ${o.milestoneId}: ${task.title}`,
    decider: { kind: 'rule', rule: 'queue-documenter' },
    undo: { before: { id } },
  } as NewDigestEntry);
  return { status: 'added', taskId: id };
}

export interface ArchiveOptions {
  root: string;
  milestoneId: string;
  summary: string;
  branch: string;
  worktreeDir: string;
  regressionCommand?: string;
  pauseBetweenMilestones?: boolean;
}

export type FinishOutcome =
  | { status: 'archived'; pause: boolean }
  | { status: 'hold'; reason: 'check_failed'; detail: string };

type Attempt = { done: true } | { done: false; detail: string; retry: boolean };

async function attempt(o: ArchiveOptions, deps: FinishDeps): Promise<Attempt> {
  try {
    const res = await deps.archive(o.root, {
      ids: [o.milestoneId], summaries: { [o.milestoneId]: o.summary },
      check: o.regressionCommand, cwd: o.worktreeDir,
    });
    if (res.timedOut) return { done: false, detail: 'The archive suite timed out', retry: true };
    return { done: true };
  } catch (err: any) {
    return { done: false, detail: err?.message ?? String(err), retry: false };
  }
}

/** Archives with the regression run in the milestone worktree; a timeout retries once. */
export async function archiveAndAdvance(
  o: ArchiveOptions, deps: FinishDeps,
): Promise<FinishOutcome> {
  let result = await attempt(o, deps);
  if (!result.done && result.retry) {
    await deps.sleep(ARCHIVE_RETRY_MS);
    result = await attempt(o, deps);
  }
  if (!result.done) return { status: 'hold', reason: 'check_failed', detail: result.detail };
  deps.notify(`${o.milestoneId} is ready on ${o.branch}. Merge it with git merge ${o.branch}.`);
  return { status: 'archived', pause: o.pauseBetweenMilestones === true };
}

export function defaultFinishDeps(notify: (message: string) => void): FinishDeps {
  return {
    tasks: (root, milestoneId) => {
      const plan = loadPlan(statePath(resolveState(root), 'plan'), { silent: true });
      const m = plan?.milestones.find((x: { id: string }) => x.id === milestoneId);
      return m?.tasks ?? [];
    },
    addTask: async (root, milestone, t) => {
      const added = await runTaskAdd(t.title, root, {
        milestone, agent: t.assignedSubagent, verify: t.verificationCommand, files: t.targetFiles,
        description: t.description, complexity: t.complexity, accept: t.acceptanceCriteria, json: true,
      });
      return added ? added.task.id : null;
    },
    digest: (root, entry) => { appendDigest(root, entry); },
    archive: (root, request) => archiveMilestones(root, request),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    notify,
  };
}

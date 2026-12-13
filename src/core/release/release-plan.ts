// Release plan: the next version and a changelog draft from the tasks completed since the last tag.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { planStore } from '../../modules/plan/index.js';
import { resolveState, statePath } from '../../modules/state/index.js';
import { loadSettings } from '../../modules/settings/index.js';
import type { MasterPlanTask, MilestoneArchiveInfo } from '../../modules/state/index.js';

export type Bump = 'major' | 'minor' | 'patch' | 'none';

export interface ChangelogDraft {
  breaking: string[];
  features: string[];
  fixes: string[];
}

export interface UnknownTask {
  id: string;
  title: string;
}

export type ReleasePlan =
  | {
    ok: true;
    lastTag: string | null;
    current: string;
    bump: Bump;
    next: string | null;
    taskCount: number;
    changelog: ChangelogDraft;
    markdown: string;
  }
  | { ok: false; error: string; unknown?: UnknownTask[] };

interface Candidate {
  task: MasterPlanTask;
  // The commit that archived its milestone, if any.
  commit: string | null;
}

function git(cwd: string, args: string[]) {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  if (res.error) throw new Error(`git failed: ${res.error.message}`);
  return { status: res.status, out: (res.stdout ?? '').trim(), err: (res.stderr ?? '').trim() };
}

function gitOrThrow(cwd: string, args: string[]): string {
  const res = git(cwd, args);
  if (res.status !== 0) throw new Error(`git ${args[0]} failed: ${res.err || res.out}`);
  return res.out;
}

function lastTag(root: string): string | null {
  const out = gitOrThrow(root, ['tag', '--list', 'v*', '--merged', 'HEAD', '--sort=-v:refname']);
  return out.split('\n')[0]?.trim() || null;
}

function isAncestor(root: string, ancestor: string, descendant: string): boolean {
  const res = git(root, ['merge-base', '--is-ancestor', ancestor, descendant]);
  if (res.status === 0) return true;
  if (res.status === 1) return false;
  throw new Error(`git merge-base failed: ${res.err}`);
}

function readArchivedTasks(root: string, info: MilestoneArchiveInfo, id: string): MasterPlanTask[] {
  const file = path.join(statePath(resolveState(root), 'archiveDir'), `${id}.json`);
  let saved: { tasks?: MasterPlanTask[] };
  try {
    saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err: any) {
    throw new Error(`The archive of ${id} cannot be read: ${err?.message}`);
  }
  return saved.tasks ?? [];
}

function collectCandidates(root: string): Candidate[] {
  const plan = planStore.readPlan(root);
  if (!plan) throw new Error('No plan found for this project.');
  const found: Candidate[] = [];
  for (const milestone of plan.milestones) {
    const info = milestone.archived;
    const tasks = info ? readArchivedTasks(root, info, milestone.id) : milestone.tasks;
    for (const task of tasks) {
      if (task.status === 'completed') found.push({ task, commit: info?.commit ?? null });
    }
  }
  return found;
}

// The creation time of the tag, in ms.
function tagTime(root: string, tag: string): number {
  const out = gitOrThrow(root, ['for-each-ref', `refs/tags/${tag}`, '--format=%(creatordate:iso-strict)']);
  const time = Date.parse(out);
  if (Number.isNaN(time)) throw new Error(`The creation time of tag ${tag} cannot be read.`);
  return time;
}

// A task counts when it completed after the tag. With no time, its archive commit is
// used: in HEAD and not in the tag. With neither, it counts.
function isAfterTag(root: string, c: Candidate, tag: string | null): boolean {
  if (!tag) return true;
  const at = c.task.completedAt ? Date.parse(c.task.completedAt) : NaN;
  if (!Number.isNaN(at)) return at > tagTime(root, tag);
  if (!c.commit) return true;
  if (!isAncestor(root, c.commit, 'HEAD')) return false;
  return !isAncestor(root, c.commit, tag);
}

function parseVersion(tag: string | null): [number, number, number] {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(tag ?? '');
  if (!m) return [0, 0, 0];
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function computeBump(kinds: string[], current: string): Bump {
  const preOne = parseVersion(current)[0] < 1;
  if (kinds.includes('breaking')) return preOne ? 'minor' : 'major';
  if (kinds.includes('feature')) return 'minor';
  if (kinds.includes('fix')) return 'patch';
  return 'none';
}

function applyBump(current: string, bump: Bump): string | null {
  const [major, minor, patch] = parseVersion(current);
  if (bump === 'major') return `${major + 1}.0.0`;
  if (bump === 'minor') return `${major}.${minor + 1}.0`;
  if (bump === 'patch') return `${major}.${minor}.${patch + 1}`;
  return null;
}

function draftChangelog(tasks: MasterPlanTask[]): ChangelogDraft {
  const titles = (kind: string) => tasks.filter((t) => t.changeKind === kind).map((t) => t.title);
  return { breaking: titles('breaking'), features: titles('feature'), fixes: titles('fix') };
}

export function renderChangelog(draft: ChangelogDraft): string {
  const sections: [string, string[]][] = [
    ['Breaking', draft.breaking], ['Features', draft.features], ['Fixes', draft.fixes],
  ];
  return sections
    .filter(([, items]) => items.length > 0)
    .map(([name, items]) => `### ${name}\n\n${items.map((i) => `- ${i}`).join('\n')}`)
    .join('\n\n');
}

// Runs the project's own breaking-change check; null when it passes or is unset.
function breakingCheckError(root: string, tasks: MasterPlanTask[]): string | null {
  const command = loadSettings(root).release.breakingCheck;
  if (!command) return null;
  if (tasks.some((t) => t.changeKind === 'breaking')) return null;
  const res = spawnSync(command, { cwd: root, shell: true, encoding: 'utf8', windowsHide: true });
  if (res.status === 0) return null;
  return `The release.breakingCheck command failed (${command}) and no task is marked breaking. `
    + 'Mark the task that changed the public surface breaking, or fix the check.';
}

function buildPlan(root: string): ReleasePlan {
  gitOrThrow(root, ['rev-parse', '--verify', 'HEAD']);
  const tag = lastTag(root);
  const tasks = collectCandidates(root).filter((c) => isAfterTag(root, c, tag)).map((c) => c.task);
  const unknown = tasks.filter((t) => !t.changeKind).map((t) => ({ id: t.id, title: t.title }));
  if (unknown.length > 0) {
    const error = `${unknown.length} completed task(s) have no change kind. `
      + 'The PM must classify them first (nativ plan edit --change <kind>).';
    return { ok: false, error, unknown };
  }
  const checkError = breakingCheckError(root, tasks);
  if (checkError) return { ok: false, error: checkError };
  const current = parseVersion(tag).join('.');
  const bump = computeBump(tasks.map((t) => t.changeKind as string), current);
  const changelog = draftChangelog(tasks);
  const next = applyBump(current, bump);
  return {
    ok: true, lastTag: tag, current, bump, next, taskCount: tasks.length,
    changelog, markdown: renderChangelog(changelog),
  };
}

export function planRelease(root: string): ReleasePlan {
  try {
    return buildPlan(root);
  } catch (err: any) {
    return { ok: false, error: err?.message ?? String(err) };
  }
}

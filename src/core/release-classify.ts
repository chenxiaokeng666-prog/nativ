// Release classify: set the change kind on completed tasks, live or inside a milestone archive.
import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { planStore } from '../modules/plan/index.js';
import {
  CHANGE_KINDS, resolveState, statePath, withFileLockSync, writeJsonAtomicSync,
} from '../modules/state/index.js';
import type { ChangeKind, MasterPlan, MasterPlanTask } from '../modules/state/index.js';
import { appendDigest } from './review-digest.js';

export interface ClassifyChange {
  id: string;
  previous: ChangeKind | null;
  archive?: string;
}

export type ClassifyResult =
  | { ok: true; kind: ChangeKind; changes: ClassifyChange[] }
  | { ok: false; error: string };

export interface ReleaseClassifyOptions {
  change?: string;
  json?: boolean;
}

// Claimed: the role is self-declared, so the digest says so.
const DECIDER = {
  kind: 'agent' as const, role: 'architect' as const, provider: 'cli', model: 'unknown', claimed: true as const,
};

const archiveFile = (root: string, id: string): string =>
  path.join(statePath(resolveState(root), 'archiveDir'), `${id}.json`);

function readArchive(root: string, id: string): { tasks?: MasterPlanTask[] } {
  const file = archiveFile(root, id);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err: any) {
    throw new Error(`The archive of ${id} cannot be read: ${err?.message}`);
  }
}

// Finds each id in the live plan or an archive; the first problem refuses the whole call.
function locate(root: string, plan: MasterPlan, ids: string[]): ClassifyChange[] | string {
  const found: ClassifyChange[] = [];
  const archives = new Map<string, { tasks?: MasterPlanTask[] }>();
  for (const id of ids) {
    const live = plan.milestones.flatMap((m) => m.tasks).find((t) => t.id === id);
    let task = live;
    let archive: string | undefined;
    if (!live) {
      const owner = plan.milestones.find((m) => m.archived?.taskIds?.includes(id));
      if (!owner) return `Unknown task ${id}.`;
      if (!archives.has(owner.id)) archives.set(owner.id, readArchive(root, owner.id));
      task = archives.get(owner.id)!.tasks?.find((t) => t.id === id);
      archive = owner.id;
    }
    if (!task) return `Unknown task ${id}.`;
    if (task.status !== 'completed') return `${id} is ${task.status}, not completed.`;
    found.push({ id, previous: task.changeKind ?? null, ...(archive ? { archive } : {}) });
  }
  return found;
}

function setKind(task: MasterPlanTask, kind: ChangeKind): void {
  task.changeKind = kind;
}

function writeArchive(root: string, archive: string, ids: string[], kind: ChangeKind): void {
  const file = archiveFile(root, archive);
  withFileLockSync(file, () => {
    const doc = readArchive(root, archive);
    for (const task of doc.tasks ?? []) if (ids.includes(task.id)) setKind(task, kind);
    writeJsonAtomicSync(file, doc);
  });
}

export async function classifyTasks(root: string, ids: string[], kind: string): Promise<ClassifyResult> {
  if (!CHANGE_KINDS.includes(kind as ChangeKind)) {
    return { ok: false, error: `The change kind must be one of: ${CHANGE_KINDS.join(', ')}.` };
  }
  if (ids.length === 0) return { ok: false, error: 'Give at least one task id.' };
  const wanted = kind as ChangeKind;
  const plan = planStore.readPlan(root);
  if (!plan) return { ok: false, error: 'No plan found for this project.' };
  const changes = locate(root, plan, ids);
  if (typeof changes === 'string') return { ok: false, error: changes };
  const live = changes.filter((c) => !c.archive).map((c) => c.id);
  const done = await planStore.edit(root, (p) => {
    const again = locate(root, p, live);
    if (typeof again === 'string') return again;
    for (const t of p.milestones.flatMap((m) => m.tasks)) if (live.includes(t.id)) setKind(t, wanted);
    return null;
  });
  if (!done.ok) return { ok: false, error: done.reason };
  const archives = [...new Set(changes.map((c) => c.archive).filter((a): a is string => !!a))];
  for (const a of archives) {
    writeArchive(root, a, changes.filter((c) => c.archive === a).map((c) => c.id), wanted);
  }
  appendDigest(root, {
    kind: 'plan_change', ref: 'release-classify', decision: 'applied', decider: DECIDER,
    summary: `Classified ${ids.join(', ')} as ${wanted}`,
    undo: { before: { op: 'release-classify', changes } },
  });
  return { ok: true, kind: wanted, changes };
}

export async function runReleaseClassify(ids: string[], options: ReleaseClassifyOptions = {}) {
  const result = await classifyTasks(process.cwd(), ids, options.change ?? '');
  if (options.json) console.log(JSON.stringify(result, null, 2));
  else if (!result.ok) console.error(pc.red(`✖ ${result.error}`));
  else console.log(pc.green(`✔ Set ${result.kind} on ${result.changes.length} task(s).`));
  if (!result.ok) process.exitCode = 1;
  return result;
}

// Undo: puts every previous kind back, live tasks under the plan lock, archives under theirs.
export function restoreKinds(root: string, changes: ClassifyChange[]): string | null {
  const prev = new Map(changes.map((c) => [c.id, c]));
  const refusal = planStore.undo(root, (plan) => {
    for (const t of plan.milestones.flatMap((m) => m.tasks)) {
      const c = prev.get(t.id);
      if (!c || c.archive) continue;
      if (c.previous) t.changeKind = c.previous;
      else delete t.changeKind;
    }
    return null;
  });
  if (refusal) return refusal;
  const archives = [...new Set(changes.map((c) => c.archive).filter((a): a is string => !!a))];
  for (const a of archives) {
    const file = archiveFile(root, a);
    withFileLockSync(file, () => {
      const doc = readArchive(root, a);
      for (const t of doc.tasks ?? []) {
        const c = prev.get(t.id);
        if (!c || c.archive !== a) continue;
        if (c.previous) t.changeKind = c.previous;
        else delete t.changeKind;
      }
      writeJsonAtomicSync(file, doc);
    });
  }
  return null;
}

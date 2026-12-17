import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROLE_TABLE, canonicalRole, resolveState } from '../../modules/state/index.js';
import type { SettingsRole as ProviderRole } from '../../modules/settings/index.js';
import { TASK_RUBRIC, parseTaskJudgement } from '../review/rubric.js';

/**
 * nativ · Eval judge (design section 14). Judges a sample of finished tasks with a model that
 * differs from the doer's. It never affects completion; results go to <state>/judgements.json.
 */

export interface JudgeTask {
  id: string;
  title: string;
  description?: string;
  targetFiles?: string[];
  assignedSubagent?: string;
  /** The task's diff; judged along with the description when given. */
  diff?: string;
}

export interface Judgement {
  taskId: string;
  status: 'judged' | 'not_measured';
  score?: number;
  note?: string;
  judge?: { provider: string; model: string | null };
  /** The doer's role and model, kept so the scorecard can group scores. */
  doer?: { role: string; model: string | null };
  at: string;
}

type JudgeRole = ProviderRole;

export interface JudgeRequest {
  system: string;
  prompt: string;
  json: boolean;
}

export interface RoleChoice {
  provider: string;
  model: string | null;
}

export interface JudgeDeps {
  /** Required: the role settings lookup, passed by the caller. */
  resolve?: (role: ProviderRole) => RoleChoice;
  /** Required to judge: the caller passes the provider chain call (core may not import providers). */
  complete?: (role: JudgeRole, root: string, req: JudgeRequest) => Promise<{
    provider: string; model: string; text: string;
  }>;
  now?: () => Date;
}

/** Decision O12: a fifth of finished tasks, never paid overage. */
export const DEFAULT_SAMPLE_RATE = 0.2;
// Candidates are the canonical harness roles, in table order.
const JUDGE_ROLES: ProviderRole[] = ROLE_TABLE
  .filter((e) => e.kind === 'harness' && !e.aliasOf)
  .map((e) => e.id as ProviderRole);

export const judgementsPath = (root: string): string =>
  path.join(resolveState(root).stateDir, 'judgements.json');

export function loadJudgements(root: string): Judgement[] {
  const file = judgementsPath(root);
  if (!fs.existsSync(file)) return [];
  let data: { judgements?: unknown };
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`Cannot read ${file}: ${(err as Error).message}`);
  }
  if (!data || !Array.isArray(data.judgements)) {
    throw new Error(`${file} is malformed: expected a "judgements" array.`);
  }
  return data.judgements as Judgement[];
}

/** Same task id always gives the same pick, so a rerun does not change the sample. */
export function inSample(taskId: string, rate: number = DEFAULT_SAMPLE_RATE): boolean {
  const digest = crypto.createHash('sha256').update(taskId).digest();
  return digest.readUInt16BE(0) / 0x10000 < rate;
}

function modelFamily(model: string | null): string | null {
  return model ? model.split(/[-/:]/)[0].toLowerCase() : null;
}

const FAMILY_PREFIX: Record<string, string> = { codex: 'openai', openai: 'openai' };

function providerKind(provider: string): string {
  const prefix = provider.split('-')[0];
  return FAMILY_PREFIX[prefix] ?? prefix;
}

/** True when the judge shares both provider family and model family with the doer. */
export function sameFamily(doer: RoleChoice, judge: RoleChoice): boolean {
  if (providerKind(doer.provider) !== providerKind(judge.provider)) return false;
  const a = modelFamily(doer.model);
  const b = modelFamily(judge.model);
  return a === null || b === null || a === b;
}

/** First configured judging role that differs from the doer, or null (not measured). */
export function pickJudgeRole(
  doer: RoleChoice,
  resolve: NonNullable<JudgeDeps['resolve']>,
): ProviderRole | null {
  return JUDGE_ROLES.find((role) => !sameFamily(doer, resolve(role))) ?? null;
}

const MAX_DIFF_CHARS = 30000;

function packet(task: JudgeTask): string {
  const files = (task.targetFiles ?? []).join(', ');
  const head = `Task ${task.id}: ${task.title}\n${task.description ?? ''}\nTarget files: ${files}`;
  return task.diff ? `${head}\nDiff:\n${task.diff.slice(0, MAX_DIFF_CHARS)}` : head;
}

/** The task's own role through the role table; tasks with no known role ran as a worker. */
function doerRole(task: JudgeTask): ProviderRole {
  const canonical = task.assignedSubagent ? canonicalRole(task.assignedSubagent) : null;
  return (canonical ?? 'worker') as ProviderRole;
}

function notMeasured(taskId: string, at: string): Judgement {
  return { taskId, status: 'not_measured', at };
}

/** Judges one task. Provider failures propagate; the caller decides to stop the run. */
export async function judgeTask(root: string, task: JudgeTask, deps: JudgeDeps = {}): Promise<Judgement> {
  const resolve = deps.resolve;
  if (!resolve) throw new Error('judgeTask needs deps.resolve (the role settings lookup).');
  const complete = deps.complete;
  if (!complete) throw new Error('judgeTask needs deps.complete (the provider chain call).');
  const at = (deps.now ?? (() => new Date()))().toISOString();
  const doer = resolve(doerRole(task));
  const role = pickJudgeRole(doer, resolve);
  if (!role) return notMeasured(task.id, at);
  const reply = await complete(role, root, { system: TASK_RUBRIC, prompt: packet(task), json: true });
  // The chain may fall back to the doer's own model; that is never a judgement.
  if (sameFamily(doer, reply)) return notMeasured(task.id, at);
  const parsed = parseTaskJudgement(reply.text);
  if (!parsed) return notMeasured(task.id, at);
  const judge = { provider: reply.provider, model: reply.model };
  return { taskId: task.id, status: 'judged', ...parsed, judge, at };
}

function save(root: string, kept: Judgement[]): void {
  fs.mkdirSync(path.dirname(judgementsPath(root)), { recursive: true });
  const tmp = `${judgementsPath(root)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, judgements: kept }, null, 2));
  fs.renameSync(tmp, judgementsPath(root));
}

const STOP_CODES = new Set(['NO_CREDENTIALS', 'RATE_LIMITED']);

/** Judges the sampled tasks not yet judged; stops quietly at a usage limit or missing login. */
export async function runJudge(
  root: string,
  tasks: JudgeTask[],
  deps: JudgeDeps = {},
  rate: number = DEFAULT_SAMPLE_RATE,
): Promise<Judgement[]> {
  const kept = loadJudgements(root);
  // A not_measured entry is retried: a differing role may exist now.
  const seen = new Set(kept.filter((j) => j.status === 'judged').map((j) => j.taskId));
  for (const task of tasks.filter((t) => inSample(t.id, rate) && !seen.has(t.id))) {
    try {
      const result = await judgeTask(root, task, deps);
      const old = kept.findIndex((j) => j.taskId === task.id);
      if (old >= 0) kept.splice(old, 1);
      kept.push(result);
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (!code || !STOP_CODES.has(code)) throw err;
      break;
    }
  }
  save(root, kept);
  return kept;
}

/**
 * Judges each given task once (the opt-in per-task judge). Any failure, including a usage limit,
 * marks that task not measured; nothing here throws, so a milestone check never fails on it.
 */
export async function judgeEachTask(
  root: string,
  tasks: JudgeTask[],
  deps: JudgeDeps = {},
): Promise<Judgement[]> {
  const kept = loadJudgements(root);
  const now = deps.now ?? (() => new Date());
  for (const task of tasks) {
    if (kept.some((j) => j.taskId === task.id && j.status === 'judged')) continue;
    const role = doerRole(task);
    const model = deps.resolve ? deps.resolve(role).model : null;
    let result: Judgement;
    try {
      result = await judgeTask(root, task, deps);
    } catch {
      result = notMeasured(task.id, now().toISOString());
    }
    const index = kept.findIndex((j) => j.taskId === task.id);
    if (index >= 0) kept.splice(index, 1);
    kept.push({ ...result, doer: { role, model } });
  }
  save(root, kept);
  return kept;
}

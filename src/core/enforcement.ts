/**
 * nativ · Role enforcement core.
 *
 * Decides whether a file write by an agent stays inside its role: the active task's `targetFiles`,
 * never a protected contract, never a secret. Claude Code calls this through the `nativ hook check`
 * PreToolUse hook, so the boundary is enforced on the tool call itself, not by prompt text.
 *
 * Modes (`enforcement` in .nativ/config.json): `warn` (default) allows the call and tells the agent,
 * `block` denies it, `off` disables the check. The check is advisory infrastructure: anything it
 * cannot understand is allowed.
 */

import fs from 'node:fs';
import path from 'node:path';
import { EXAMPLE_ENV_FILES } from '../db/env-parser.js';
import { resolveMainRoot, resolveProjectRoot } from './root-resolver.js';
import { checkWorktreeEscape, isTaskUnlocked } from './enforcement-roles.js';

export {
  addTaskUnlock, evaluateHookPayload, extractWritePath, isTaskUnlocked, removeTaskUnlock,
  type HookCheck,
} from './enforcement-roles.js';

export type EnforcementMode = 'off' | 'warn' | 'block';
export type ViolationRule = 'protected_path' | 'secret_path' | 'out_of_scope' | 'role_scope' | 'web_leak'
  | 'worktree_escape'
  | 'helper_model';
export type EnforcementDecision = 'allow' | 'warn' | 'deny';

export const DEFAULT_ENFORCEMENT_MODE: EnforcementMode = 'warn';

/** Roles other than these are treated as ordinary workers. The architect is the only role that may edit contracts. */
export const ARCHITECT_ROLE = 'architect';
export const ROLE_ENV = 'NATIV_ROLE';

/**
 * Agents that ship in a plugin report agent_type as `<plugin>:<agent>`, so nativ's own plugin architect arrives
 * as `nativ:architect`. Exactly these two names count. Stripping arbitrary prefixes would hand contract access
 * to any other plugin's `x:architect`.
 */
export const ARCHITECT_ROLES: ReadonlySet<string> = new Set([ARCHITECT_ROLE, `nativ:${ARCHITECT_ROLE}`]);

/** Parses JSON that may start with a byte-order mark, which Windows PowerShell and many editors write. */
export function parseJsonLoose<T = unknown>(text: string): T {
  return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text) as T;
}

const CONFIG_FILE = path.join('.nativ', 'config.json');

export interface WriteCheckInput {
  /** Path the tool wants to write, absolute or relative to `cwd`. */
  filePath: string;
  toolName: string;
  /** Working directory of the agent; decides the project root and, in a worktree, which task it belongs to. */
  cwd: string;
  /** `architect` may edit `.ai/` contracts; everything else may not. Defaults to NATIV_ROLE. */
  role?: string;
  /** Overrides the configured mode (tests and `nativ hook check --mode`). */
  mode?: EnforcementMode;
}

export interface WriteCheckResult {
  decision: EnforcementDecision;
  mode: EnforcementMode;
  rule?: ViolationRule;
  /** Human-readable explanation, addressed to the agent. */
  reason?: string;
  root: string;
  /** Path relative to the project root, forward slashes; null when the file is outside the project. */
  relPath: string | null;
  /** In-progress task(s) the write was judged against. */
  taskIds: string[];
}

export interface PlanTaskLite {
  id: string;
  status: string;
  targetFiles: string[];
}

// ─── Config and unlocks ────────────────────────────────────────────────────────────────────────────

export function loadEnforcementMode(root: string): EnforcementMode {
  try {
    const text = fs.readFileSync(path.join(root, CONFIG_FILE), 'utf8');
    const raw = parseJsonLoose<{ enforcement?: unknown; profile?: unknown }>(text);
    const mode = raw.enforcement;
    if (mode === 'off' || mode === 'warn' || mode === 'block') return mode;
    if (raw.profile === 'prototype') return 'off';
    if (raw.profile === 'solo') return 'warn';
  } catch {
    // Missing or corrupt config means the default.
  }
  return DEFAULT_ENFORCEMENT_MODE;
}

export function loadSafePeripherals(root: string): string[] {
  try {
    const raw = parseJsonLoose<{ safePeripherals?: unknown }>(fs.readFileSync(path.join(root, CONFIG_FILE), 'utf8'));
    if (Array.isArray(raw.safePeripherals)) {
      return raw.safePeripherals.filter((p): p is string => typeof p === 'string' && Boolean(p.trim()));
    }
  } catch {
    // Missing or invalid config
  }
  return [];
}

// ─── Path handling ─────────────────────────────────────────────────────────────────────────────────

const CASE_INSENSITIVE = process.platform === 'win32' || process.platform === 'darwin';

export function normalizeSlashes(p: string): string {
  return p.replace(/\\/g, '/');
}

function comparable(p: string): string {
  const n = normalizeSlashes(p);
  return CASE_INSENSITIVE ? n.toLowerCase() : n;
}

/**
 * Path relative to the project root with forward slashes. A path inside `.worktrees/task-<id>/` maps
 * to the same relative path in the main tree, so a worktree agent is judged by the same target files.
 * Returns null for paths outside the project.
 */
export function toProjectRelative(root: string, filePath: string, cwd: string): string | null {
  const absolute = path.resolve(cwd, filePath);
  let rel = path.relative(path.resolve(root), absolute);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  rel = normalizeSlashes(rel);
  const worktree = /^\.worktrees\/[^/]+\/(.+)$/.exec(rel);
  return worktree ? worktree[1] : rel;
}

/** The task a working directory belongs to when it is inside `.worktrees/task-<id>`, else null. */
export function worktreeTaskId(root: string, cwd: string): string | null {
  const rel = normalizeSlashes(path.relative(path.resolve(root), path.resolve(cwd)));
  const match = /^\.worktrees\/task-([^/]+)/.exec(rel);
  if (match) return match[1];
  return worktreeTaskFromPath(cwd);
}

/** The task of a `.worktrees/task-<id>` folder anywhere in an absolute path, else null. */
export function worktreeTaskFromPath(p: string): string | null {
  const match = /\/\.worktrees\/task-([^/]+)/.exec(normalizeSlashes(path.resolve(p)));
  return match ? match[1] : null;
}

function globToRegExp(glob: string): RegExp {
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        out += '.*';
        i++;
        if (glob[i + 1] === '/') i++;
      } else {
        out += '[^/]*';
      }
    } else if (c === '?') out += '[^/]';
    else out += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`, CASE_INSENSITIVE ? 'i' : '');
}

/** A target entry matches an exact file, a directory prefix (`src/x` or `src/x/`), or a glob. */
export function matchesTarget(relPath: string, target: string): boolean {
  const entry = normalizeSlashes(target.trim()).replace(/^\.\//, '');
  if (!entry) return false;
  const file = comparable(relPath);
  if (/[*?]/.test(entry)) return globToRegExp(entry).test(relPath);
  const dir = comparable(entry.replace(/\/$/, ''));
  return file === dir || (entry.endsWith('/') && file.startsWith(`${dir}/`));
}

// ─── Rules ─────────────────────────────────────────────────────────────────────────────────────────

const EXAMPLE_ENV = new Set(EXAMPLE_ENV_FILES.map((f) => f.toLowerCase()));

export function isSecretPath(relPath: string): boolean {
  const lower = relPath.toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  if (base === '.env' || (base.startsWith('.env.') && !EXAMPLE_ENV.has(base))) return true;
  if (/^\.(nativ|agentj)\/[^/]*\.local\.json$/.test(lower)) return true;
  return base.endsWith('.pem') || base.endsWith('.key');
}

export function isNativSettingsPath(relPath: string): boolean {
  return relPath === '.nativ' || relPath.toLowerCase().startsWith('.nativ/');
}

/** Everything under `.ai/` is written by nativ commands or the architect, never by a worker's file tools. */
export function isProtectedContractPath(relPath: string): boolean {
  return relPath === '.ai' || relPath.toLowerCase().startsWith('.ai/');
}

export function loadInProgressTasks(root: string): PlanTaskLite[] {
  return loadPlanTasks(root).filter((t) => t.status === 'in_progress');
}

function loadPlanTasks(root: string): PlanTaskLite[] {
  try {
    const plan = parseJsonLoose<{
      milestones?: Array<{ tasks?: Array<{ id?: unknown; status?: unknown; targetFiles?: unknown }> }>;
    }>(fs.readFileSync(path.join(root, '.ai', 'master_plan.json'), 'utf8'));
    const tasks: PlanTaskLite[] = [];
    for (const milestone of plan.milestones ?? []) {
      for (const task of milestone.tasks ?? []) {
        if (typeof task.id === 'string' && typeof task.status === 'string') {
          tasks.push({
            id: task.id,
            status: task.status,
            targetFiles: Array.isArray(task.targetFiles)
              ? task.targetFiles.filter((f): f is string => typeof f === 'string')
              : [],
          });
        }
      }
    }
    return tasks;
  } catch {
    return [];
  }
}

function verdict(
  mode: EnforcementMode, root: string, relPath: string | null, taskIds: string[],
  rule: ViolationRule, reason: string,
): WriteCheckResult {
  return { decision: mode === 'block' ? 'deny' : 'warn', mode, rule, reason, root, relPath, taskIds };
}

/**
 * Judges one file write. Never throws: unreadable state means "allow".
 * Order: secrets (everyone), `.ai/` contracts (non-architects), then the active task's target files.
 */
export function checkWrite(input: WriteCheckInput): WriteCheckResult {
  const root = resolveProjectRoot(input.cwd);
  // Settings and unlocks live in the main checkout; a worktree's own copy must not decide them.
  const mainRoot = resolveMainRoot(input.cwd);
  const mode = input.mode ?? loadEnforcementMode(mainRoot);
  let relPath = toProjectRelative(root, input.filePath, input.cwd);
  if (relPath === null && mainRoot !== root) {
    // A worktree session can reach the main checkout through ../..; judge those paths as its own.
    const mainRel = toProjectRelative(mainRoot, input.filePath, input.cwd);
    const guarded = (p: string) => isSecretPath(p) || isNativSettingsPath(p) || isProtectedContractPath(p);
    if (mainRel !== null && guarded(mainRel)) {
      relPath = mainRel;
    }
  }
  const allow: WriteCheckResult = { decision: 'allow', mode, root, relPath, taskIds: [] };

  const escape = checkWorktreeEscape(input, mainRoot);
  if (escape) return escape;

  if (mode === 'off' || relPath === null) return allow;

  if (isSecretPath(relPath)) {
    return verdict(
      mode,
      root,
      relPath,
      [],
      'secret_path',
      `${relPath} holds credentials. Agents must not write secret files; ask the user to edit it ` +
        'or use `nativ db` for structure-only access.',
    );
  }

  const role = (input.role ?? process.env[ROLE_ENV] ?? '').toLowerCase();
  const isArchitect = ARCHITECT_ROLES.has(role);

  // The settings decide what the gate runs and how strict the hook is, so no agent edits them.
  if (isNativSettingsPath(relPath)) {
    const reason = `${relPath} holds nativ settings, which only the operator changes. Ask the human to edit it.`;
    return verdict(mode, root, relPath, [], 'protected_path', reason);
  }

  if (isProtectedContractPath(relPath)) {
    if (isArchitect) return allow;
    return verdict(
      mode,
      root,
      relPath,
      [],
      'protected_path',
      `${relPath} is a protected contract. Only the architect role edits .ai/. ` +
        'Propose a change with `nativ task propose-patch` or escalate with ' +
        '`nativ task escalate <taskId> --type schema_flaw --details "..."`.',
    );
  }

  if (isArchitect) return allow;

  const fromWorktree =
    worktreeTaskId(root, input.cwd) ?? worktreeTaskFromPath(path.resolve(input.cwd, input.filePath));
  let tasks: PlanTaskLite[];
  if (fromWorktree) {
    // Judge by the worktree's own task whatever its status; an unknown id has no scope.
    const own = loadPlanTasks(root).find((t) => t.id === fromWorktree);
    tasks = [own ?? { id: fromWorktree, status: 'unknown', targetFiles: [] }];
  } else {
    tasks = loadInProgressTasks(root);
    if (!tasks.length) return allow;
  }

  const taskIds = tasks.map((t) => t.id);
  if (tasks.some((t) => isTaskUnlocked(mainRoot, t.id))) return { ...allow, taskIds };
  if (tasks.some((t) => t.targetFiles.some((target) => matchesTarget(relPath, target)))) return { ...allow, taskIds };

  const safePeripherals = loadSafePeripherals(mainRoot);
  if (safePeripherals.some((pattern) => matchesTarget(relPath, pattern))) return { ...allow, taskIds };

  const label = taskIds.length === 1 ? `task ${taskIds[0]}` : `tasks ${taskIds.join(', ')}`;
  const scope = tasks.flatMap((t) => t.targetFiles);
  return verdict(
    mode,
    root,
    relPath,
    taskIds,
    'out_of_scope',
    `${relPath} is outside the target files of ${label}` +
      `${scope.length ? ` (${scope.join(', ')})` : ''}. ` +
      'Stay inside the task scope. If this file really needs to change, run ' +
      '`nativ task escalate <taskId> --type architectural_ambiguity --details "..."` ' +
      'instead of editing it.',
  );
}

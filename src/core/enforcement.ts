/**
 * nativ · Role enforcement core.
 *
 * Decides whether a file write by an agent stays inside its role: the active task's `targetFiles`,
 * never a protected contract, never a secret. Claude Code calls this through the `nativ hook check`
 * PreToolUse hook, so the boundary is enforced on the tool call itself, not by prompt text.
 *
 * Modes (`enforcement` in .nativ/config.json): `block` (default) denies the call, `warn` allows it
 * and tells the agent. A stored `off` reads as `warn`. Anything the check cannot understand is allowed.
 */

import {
  canonicalPath, resolveState, resolveStateHome, statePath, isStatePath, taskOfWorktree, LEGACY_DIRS, ROLE_TABLE,
} from '../modules/state/index.js';
import fs from 'node:fs';
import path from 'node:path';
import { isSecretPath } from './redact.js';
import { parseJsonLoose } from './json-loose.js';
import type { EnforcementMode } from './profiles.js';
import { matchesTarget, normalizeSlashes, toProjectRelative } from './path-match.js';
import { resolveMainRoot, resolveProjectRoot } from './root-resolver.js';
import { checkWorktreeEscape, homeStateHit, isTaskUnlocked } from './enforcement-roles.js';
import { readTaskClaims, type TaskClaims } from './hooks/file-claims.js';
import { DEFAULT_STALE_HOURS } from '../modules/plan/index.js';

export {
  addTaskUnlock, evaluateHookPayload, homeShellWriteReason, homeStateHit, stateShellWriteReason, extractWritePath, isTaskUnlocked, removeTaskUnlock,
  type HookCheck,
} from './enforcement-roles.js';

export { parseJsonLoose, matchesTarget, normalizeSlashes, isSecretPath, toProjectRelative };

export type { EnforcementMode };
export type ViolationRule = 'protected_path' | 'secret_path' | 'out_of_scope' | 'role_scope' | 'web_leak'
  | 'worktree_escape'
  | 'helper_model'
  | 'claimed_file';
export type EnforcementDecision = 'allow' | 'warn' | 'deny' | 'ask';

export const DEFAULT_ENFORCEMENT_MODE: EnforcementMode = 'block';

/** Roles other than these are treated as ordinary workers. The architect is the only role that may edit contracts. */
function architectRow() {
  const row = ROLE_TABLE.find((r) => r.id === 'architect');
  if (!row) throw new Error('role table has no architect row');
  return row;
}

export const ARCHITECT_ROLE = architectRow().id;
export const ROLE_ENV = 'NATIV_ROLE';

/**
 * Agents that ship in a plugin report agent_type as `<plugin>:<agent>`, so nativ's own plugin architect arrives
 * as `nativ:architect`. Exactly these two names count. Stripping arbitrary prefixes would hand contract access
 * to any other plugin's `x:architect`.
 */
export const ARCHITECT_ROLES: ReadonlySet<string> = new Set([ARCHITECT_ROLE, `nativ:${ARCHITECT_ROLE}`]);


export interface WriteCheckInput {
  /** Path the tool wants to write, absolute or relative to `cwd`. */
  filePath: string;
  toolName: string;
  /** Working directory of the agent; decides the project root and, in a worktree, which task it belongs to. */
  cwd: string;
  /** `architect` may edit contract files; everything else may not. Defaults to NATIV_ROLE. */
  role?: string;
  /** Overrides the configured mode (tests and `nativ hook check --mode`). */
  mode?: EnforcementMode;
  /** The hook payload's session id; with file claims it decides whose task a main-tree write belongs to. */
  session?: string;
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

function readConfigKeys(root: string): { enforcement?: unknown; profile?: unknown } {
  try {
    const text = fs.readFileSync(statePath(resolveState(root), 'config'), 'utf8');
    return parseJsonLoose<{ enforcement?: unknown; profile?: unknown }>(text);
  } catch {
    // Missing or corrupt config means the default.
    return {};
  }
}

/** The raw stored enforcement value, including a legacy `off`, or undefined when unset. */
export function readStoredEnforcement(root: string): EnforcementMode | undefined {
  const mode = readConfigKeys(root).enforcement;
  if (mode === 'off' || mode === 'warn' || mode === 'block') return mode;
  return undefined;
}

export function loadEnforcementMode(root: string): EnforcementMode {
  const stored = readStoredEnforcement(root);
  // A stored `off` reads as warn: the check can no longer be switched off.
  if (stored === 'off') return 'warn';
  if (stored) return stored;
  if (readConfigKeys(root).profile === 'prototype') return 'warn';
  return DEFAULT_ENFORCEMENT_MODE;
}

export function loadSafePeripherals(root: string): string[] {
  try {
    const raw = parseJsonLoose<{ safePeripherals?: unknown }>(fs.readFileSync(statePath(resolveState(root), 'config'), 'utf8'));
    if (Array.isArray(raw.safePeripherals)) {
      return raw.safePeripherals.filter((p): p is string => typeof p === 'string' && Boolean(p.trim()));
    }
  } catch {
    // Missing or invalid config
  }
  return [];
}

// ─── Path handling ─────────────────────────────────────────────────────────────────────────────────

/** The task a working directory belongs to when it is inside a task worktree, else null. */
export function worktreeTaskId(root: string, cwd: string): string | null {
  return worktreeTaskFromPath(cwd, root);
}

const LEGACY_WORKTREES_RE = new RegExp(`/${LEGACY_DIRS.worktrees.replace('.', '\\.')}/task-([^/]+)`);

/**
 * The task of a task worktree folder holding `p`, in either layout, else null. Without a root, only
 * the in-tree layout can be told from the path alone.
 */
export function worktreeTaskFromPath(p: string, root?: string): string | null {
  if (root) {
    const found = taskOfWorktree(resolveState(root), p);
    if (found) return found;
  }
  const match = LEGACY_WORKTREES_RE.exec(normalizeSlashes(path.resolve(p)));
  return match ? match[1] : null;
}

// ─── Rules ─────────────────────────────────────────────────────────────────────────────────────────

function underDir(relPath: string, dirRel: string): boolean {
  const lower = relPath.toLowerCase();
  return lower === dirRel.toLowerCase() || lower.startsWith(`${dirRel.toLowerCase()}/`);
}

export function isNativSettingsPath(relPath: string, root: string = process.cwd()): boolean {
  const loc = resolveState(root);
  const current = normalizeSlashes(path.relative(loc.projectRoot, loc.settingsDir));
  // The in-tree folder stays protected after the state moves out, so a planted copy is never trusted.
  return underDir(relPath, current) || underDir(relPath, LEGACY_DIRS.settings);
}

/** Everything in the contract folder is written by nativ commands or the architect, never by a worker's file tools. */
export function isProtectedContractPath(relPath: string, root: string = process.cwd()): boolean {
  const loc = resolveState(root);
  const current = normalizeSlashes(path.relative(loc.projectRoot, loc.stateDir));
  return underDir(relPath, current) || underDir(relPath, LEGACY_DIRS.state);
}

export function loadInProgressTasks(root: string): PlanTaskLite[] {
  return loadPlanTasks(root).filter((t) => t.status === 'in_progress');
}

/** Tasks not yet finished: a worktree may exist before the task starts. */
export function loadOpenTasks(root: string): PlanTaskLite[] {
  return loadPlanTasks(root).filter((t) => t.status === 'in_progress' || t.status === 'pending');
}

function loadPlanTasks(root: string): PlanTaskLite[] {
  try {
    const plan = parseJsonLoose<{
      milestones?: Array<{ tasks?: Array<{ id?: unknown; status?: unknown; targetFiles?: unknown }> }>;
    }>(fs.readFileSync(statePath(resolveState(root), 'plan'), 'utf8'));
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

const STALE_CLAIM_MS = DEFAULT_STALE_HOURS * 3_600_000;

/**
 * In-progress tasks split by who started them: this session's, and those a different session holds
 * with a fresh claim. Tasks without a claim, or with a stale one, are in neither list.
 */
function splitByClaim(tasks: PlanTaskLite[], claims: TaskClaims, session: string | undefined, now = Date.now()) {
  const mine: PlanTaskLite[] = [];
  const others: Array<{ task: PlanTaskLite; claim: TaskClaims[string] }> = [];
  for (const task of tasks) {
    const claim = claims[task.id];
    if (!claim) continue;
    if (session && claim.session === session) mine.push(task);
    else if (now - Date.parse(claim.at) < STALE_CLAIM_MS) others.push({ task, claim });
  }
  return { mine, others };
}

function verdict(
  mode: EnforcementMode, root: string, relPath: string | null, taskIds: string[],
  rule: ViolationRule, reason: string,
): WriteCheckResult {
  return { decision: mode === 'block' ? 'deny' : 'warn', mode, rule, reason, root, relPath, taskIds };
}

function isUnderDir(dir: string, target: string): boolean {
  const rel = path.relative(canonicalPath(dir), canonicalPath(target));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/** Local settings, and any key or certificate file under the state or worktrees folders. */
function isStateSecret(root: string, abs: string): boolean {
  if (homeStateHit(abs, resolveStateHome())?.secret) return true;
  const loc = resolveState(root);
  if (isStatePath(loc, abs) === 'secret') return true;
  const base = path.basename(abs).toLowerCase();
  if (!base.endsWith('.key') && !base.endsWith('.pem')) return false;
  return [loc.stateDir, loc.settingsDir, loc.worktreesDir].some((d) => isUnderDir(d, abs));
}

/** Reads and writes of state credentials are denied for every agent, tool and mode. */
export function checkStateSecretAccess(input: WriteCheckInput): WriteCheckResult | null {
  const root = resolveProjectRoot(input.cwd);
  const abs = path.resolve(input.cwd, input.filePath);
  if (!isStateSecret(root, abs)) return null;
  const mode = input.mode ?? loadEnforcementMode(resolveMainRoot(input.cwd));
  const reason = `${abs} is nativ credential state, which agents never read or write.`;
  const relPath = toProjectRelative(root, abs, input.cwd);
  return { decision: 'deny', mode, rule: 'secret_path', reason, root, relPath, taskIds: [] };
}

type OtherProjectHit = Pick<WriteCheckResult, 'decision' | 'rule' | 'reason'>;

/** Any write into another project's folder or worktrees in the nativ home is denied. */
function otherProjectHit(abs: string, ownId: string | null): OtherProjectHit | null {
  const hit = homeStateHit(abs, resolveStateHome());
  if (!hit) return null;
  if (ownId && hit.id === (process.platform === 'win32' ? ownId.toLowerCase() : ownId)) return null;
  const reason = `${abs} belongs to another nativ project, which agents never write. Ask the human.`;
  return { decision: 'deny', rule: 'protected_path', reason };
}

/** Judges a write by absolute path, so state kept outside the project is guarded like in-tree state. */
function checkStateFolder(
  input: WriteCheckInput, root: string, mode: EnforcementMode, isArchitect: boolean,
): WriteCheckResult | null {
  const abs = path.resolve(input.cwd, input.filePath);
  const secret = checkStateSecretAccess(input);
  if (secret) return { ...secret, mode };
  const loc = resolveState(root);
  const other = otherProjectHit(abs, loc.projectId);
  if (other) return { ...other, mode, root, relPath: toProjectRelative(root, abs, input.cwd), taskIds: [] };
  const kind = isStatePath(loc, abs);
  if (!kind) return null;
  const base = { mode, root, relPath: toProjectRelative(root, abs, input.cwd), taskIds: [] as string[] };
  if (kind === 'secret' || kind === 'settings') {
    const what = kind === 'secret' ? 'credential' : 'settings';
    const reason = `${abs} is nativ ${what} state, which agents never write. Ask the human to change it.`;
    const rule = kind === 'secret' ? 'secret_path' : 'protected_path';
    return { ...base, decision: 'deny', rule, reason };
  }
  const reason = `${abs} is protected nativ state (${kind}). Only the architect edits it, with the human's yes. ` +
    'Propose a change with `nativ task propose-patch` or escalate with `nativ task escalate`.';
  if (isArchitect) return { ...base, decision: 'ask', rule: 'protected_path', reason };
  const decision = mode === 'block' ? 'deny' : 'ask';
  return { ...base, decision, rule: 'protected_path', reason };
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
    const guarded = (p: string) => isSecretPath(p) || isNativSettingsPath(p, root) || isProtectedContractPath(p, root);
    if (mainRel !== null && guarded(mainRel)) {
      relPath = mainRel;
    }
  }
  const allow: WriteCheckResult = { decision: 'allow', mode, root, relPath, taskIds: [] };

  const escape = checkWorktreeEscape(input, mainRoot);
  if (escape) return escape;

  const role = (input.role ?? process.env[ROLE_ENV] ?? '').toLowerCase();
  const isArchitect = ARCHITECT_ROLES.has(role);
  // Paths the project-relative rules below already judge keep their messages.
  const judgedBelow = relPath !== null
    && (isSecretPath(relPath) || isNativSettingsPath(relPath, root) || isProtectedContractPath(relPath, root));
  if (mode === 'off' && !judgedBelow) {
    const abs = path.resolve(input.cwd, input.filePath);
    const homeSecret = homeStateHit(abs, resolveStateHome())?.secret;
    if (homeSecret) return checkStateSecretAccess(input) ?? allow;
  }
  if (mode !== 'off' && !judgedBelow) {
    const stateHit = checkStateFolder(input, root, mode, isArchitect);
    if (stateHit) return stateHit;
  }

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

  // The settings decide what the gate runs and how strict the hook is, so no agent edits them.
  if (isNativSettingsPath(relPath, root)) {
    const reason = `${relPath} holds nativ settings, which only the operator changes. Ask the human to edit it.`;
    return verdict(mode, root, relPath, [], 'protected_path', reason);
  }

  if (isProtectedContractPath(relPath, root)) {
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
    worktreeTaskId(root, input.cwd) ?? worktreeTaskFromPath(path.resolve(input.cwd, input.filePath), root);
  let tasks: PlanTaskLite[];
  if (fromWorktree) {
    // Judge by the worktree's own task whatever its status; an unknown id has no scope.
    const own = loadPlanTasks(root).find((t) => t.id === fromWorktree);
    tasks = [own ?? { id: fromWorktree, status: 'unknown', targetFiles: [] }];
  } else {
    tasks = loadInProgressTasks(root);
    if (!tasks.length) return allow;
    const split = splitByClaim(tasks, readTaskClaims(mainRoot), input.session);
    if (split.mine.some((t) => t.targetFiles.some((target) => matchesTarget(relPath, target)))) {
      return { ...allow, taskIds: split.mine.map((t) => t.id) };
    }
    const held = split.others.find((o) => o.task.targetFiles.some((target) => matchesTarget(relPath, target)));
    if (held) {
      const who = held.claim.cli ? `an agent in ${held.claim.cli}` : 'another agent';
      return verdict(mode, root, relPath, [held.task.id], 'claimed_file',
        `${relPath} belongs to task ${held.task.id}, which ${who} started at ${held.claim.at} and is still working on. ` +
        'Leave it to that agent. If your task needs it, run ' +
        '`nativ task escalate <taskId> --type dependency_conflict --details "..."` instead of editing it.');
    }
    // Tasks another session holds never widen this write's scope; unclaimed ones keep the older rule.
    const heldIds = new Set(split.others.map((o) => o.task.id));
    tasks = tasks.filter((t) => !heldIds.has(t.id));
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

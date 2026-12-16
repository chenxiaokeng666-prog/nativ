/**
 * nativ · Role checks for the enforcement hook: worktree escape, architect-only shell verbs,
 * researcher and documenter scope, and the PreToolUse payload reader.
 */

import { resolveState, resolveStateHome, statePath, worktreeDirFor, ROLE_TABLE } from '../modules/state/index.js';
import fs from 'node:fs';
import path from 'node:path';
import { resolveMainRoot, resolveProjectRoot } from './root-resolver.js';
import { checkWorktreeShell } from './worktree-shell-guard.js';
import { isDocPath } from './doc-paths.js';
import { mutateJsonFileSync } from './lock-manager.js';
import {
  ARCHITECT_ROLE, ARCHITECT_ROLES, parseJsonLoose, ROLE_ENV, checkWrite, loadOpenTasks, matchesTarget,
  normalizeSlashes, toProjectRelative, worktreeTaskId,
  type EnforcementMode, type WriteCheckInput, type WriteCheckResult,
} from './enforcement.js';


// ─── Unlocks ───

interface UnlockEntry {
  taskId: string;
  at: string;
  reason?: string;
  by?: string;
}

interface UnlockFile {
  unlocks: UnlockEntry[];
}

function readUnlocks(root: string): UnlockFile {
  try {
    const raw = parseJsonLoose<UnlockFile>(fs.readFileSync(statePath(resolveState(root), 'unlocks'), 'utf8'));
    if (raw && Array.isArray(raw.unlocks)) return raw;
  } catch {
    // Fall through to empty.
  }
  return { unlocks: [] };
}

/** Applies `change` to the unlock list under its lock; returns whether anything changed. */
function mutateUnlocks(root: string, change: (unlocks: UnlockEntry[]) => UnlockEntry[] | null): boolean {
  let changed = false;
  mutateJsonFileSync<Record<string, unknown>>(statePath(resolveState(root), 'unlocks'), (file) => {
    const current = Array.isArray(file.unlocks) ? (file.unlocks as UnlockEntry[]) : [];
    const next = change(current);
    if (next) {
      file.unlocks = next;
      changed = true;
    } else {
      file.unlocks = current;
    }
  });
  return changed;
}

export function isTaskUnlocked(root: string, taskId: string): boolean {
  return readUnlocks(root).unlocks.some((u) => u.taskId === taskId);
}

/** Lifts scope enforcement for one task until it is revoked or the task stops being in progress. */
export function addTaskUnlock(root: string, taskId: string, reason?: string, by?: string): void {
  const entry: UnlockEntry = {
    taskId, at: new Date().toISOString(), ...(reason ? { reason } : {}), ...(by ? { by } : {}),
  };
  mutateUnlocks(root, (unlocks) => (unlocks.some((u) => u.taskId === taskId) ? null : [...unlocks, entry]));
}

export function removeTaskUnlock(root: string, taskId: string): boolean {
  return mutateUnlocks(root, (unlocks) => {
    if (!unlocks.some((u) => u.taskId === taskId)) return null;
    return unlocks.filter((u) => u.taskId !== taskId);
  });
}

/** Whether a task works in its own worktree: the folder exists, or the writer's env says so. */
function holdsWorktree(mainRoot: string, taskId: string): boolean {
  if (process.env.NATIV_TASK_ID === taskId && process.env.NATIV_WORKTREE) return true;
  return fs.existsSync(worktreeDirFor(resolveState(mainRoot), taskId));
}

/** A task agent is a non-architect subagent, or runs in a worktree or has the worktree env. */
function isTaskWriter(cwd: string, mainRoot: string, role?: string): boolean {
  const agent = (role ?? '').toLowerCase();
  if (agent && !ARCHITECT_ROLES.has(agent)) return true;
  if (process.env.NATIV_TASK_ID && process.env.NATIV_WORKTREE) return true;
  return worktreeTaskId(mainRoot, cwd) !== null;
}

/**
 * Denies, in every mode, a write to the main-checkout copy of a file a worktree task targets.
 * Raw paths are compared, so a write inside `.worktrees/` is never taken for a main-checkout write.
 */
export function checkWorktreeEscape(input: WriteCheckInput, mainRoot: string): WriteCheckResult | null {
  if (!isTaskWriter(input.cwd, mainRoot, input.role)) return null;
  const rel = path.relative(path.resolve(mainRoot), path.resolve(input.cwd, input.filePath));
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  const relPath = normalizeSlashes(rel);
  const loc = resolveState(mainRoot);
  const inWorktrees = path.relative(loc.worktreesDir, path.resolve(input.cwd, input.filePath));
  if (!inWorktrees.startsWith('..') && !path.isAbsolute(inWorktrees)) return null;
  const held = loadOpenTasks(mainRoot).filter(
    (t) => holdsWorktree(mainRoot, t.id) && t.targetFiles.some((target) => matchesTarget(relPath, target)),
  );
  if (!held.length) return null;
  const dirs = held.map((t) => path.join(worktreeDirFor(loc, t.id), relPath));
  const reason = `${relPath} is the main-checkout copy of a file a worktree task owns. ` +
    `Write ${dirs.join(' or ')} instead.`;
  const taskIds = held.map((t) => t.id);
  return { decision: 'deny', mode: 'block', rule: 'worktree_escape', reason, root: mainRoot, relPath, taskIds };
}

// ─── Hook I/O ──────────────────────────────────────────────────────────────────────────────────────

/** Tools whose input names the file they write, per the payloads Claude Code delivers to PreToolUse. */
const WRITE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

export interface HookCheck {
  /** JSON to print on stdout, or null when there is nothing to say. */
  output: Record<string, unknown> | null;
  result: WriteCheckResult | null;
}

/** Reads the path a write tool targets: `file_path`, `notebook_path` for notebooks, or `path`. */
export function extractWritePath(toolInput: unknown): string | null {
  if (!toolInput || typeof toolInput !== 'object') return null;
  const input = toolInput as Record<string, unknown>;
  for (const key of ['file_path', 'notebook_path', 'path']) {
    const value = input[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return null;
}

function architectVerbs(): Set<string> {
  const row = ROLE_TABLE.find((r) => r.id === 'architect');
  if (!row) throw new Error('role table has no architect row');
  return new Set(row.verbs);
}

export const ARCHITECT_VERBS = architectVerbs();
const ARCHITECT_FAST_RE = /plan|escalation/;
function pmVerbs(): Set<string> {
  const row = ROLE_TABLE.find((r) => r.id === 'pm');
  if (!row) throw new Error('role table has no pm row');
  return new Set([...row.verbs, 'skills unmap']);
}

/** Verbs only the PM (main session) or the architect may run. */
export const PM_VERBS: ReadonlySet<string> = pmVerbs();
const PM_FAST_RE = /skills/;

/** Returns the architect-only verb a single shell segment runs, if any. */
function architectVerb(segment: string, verbs: ReadonlySet<string> = ARCHITECT_VERBS): string | null {
  // A quoted program path may hold spaces: & 'C:\Program Files\nativ\nativ.cmd' plan edit
  const quoted = /^(['"])([^'"]*[\\/][^'"]*)\1(\s|$)/.exec(segment.trim());
  const text = quoted ? `${quoted[2].replace(/\s/g, '_')} ${segment.trim().slice(quoted[0].length)}` : segment;
  const words = text.trim().split(/\s+/).map((w) => w.replace(/^['"$]+|['"]+$/g, ''));
  while (words.length && (words[0] === '{' || /^[A-Za-z_]\w*=/.test(words[0]))) words.shift();
  const program = (words.shift() ?? '').split(/[\\/]/).pop()!.replace(/\.(cmd|exe|ps1)$/i, '').toLowerCase();
  if (program === 'env' || program === 'npx') return architectVerb(skipWrapperArgs(words, program), verbs);
  if (['bash', 'sh', 'cmd', 'powershell', 'pwsh'].includes(program)) return shellWrapperVerb(words, verbs);
  if (program === 'iex' || program === 'invoke-expression') {
    return architectVerb(words.filter((w) => !PS_COMMAND_FLAG_RE.test(w)).join(' '), verbs);
  }
  if (['start-process', 'saps', 'start'].includes(program)) return startProcessVerb(words, verbs);
  const viaNode = program === 'node' && /(^|[\\/])cli\.js$/.test(words[0] ?? '');
  if (program !== 'nativ' && !viaNode) return null;
  if (viaNode) words.shift();
  // A leading flag may take one value, so the verb starts at the first or second plain word.
  const plain = words.filter((w) => !w.startsWith('-'));
  const flags = words.filter((w) => w.startsWith('-'));
  // Help only prints usage, so any role may ask for it.
  if (flags.length && plain.length <= 2 && flags.every((w) => w === '-h' || w === '--help')) return null;
  for (const start of [0, 1]) {
    const verb = `${plain[start] ?? ''} ${plain[start + 1] ?? ''}`.toLowerCase();
    if (verbs.has(verb)) return verb;
  }
  return null;
}

const PS_COMMAND_FLAG_RE = /^-c(o(m(m(a(n(d)?)?)?)?)?)?$/i;
const SCRIPT_FILE_FLAG_RE = /^-f(i(l(e)?)?)?$/i;
const isNativWord = (w: string) => /^nativ(\.(cmd|exe|ps1))?$/i.test(w.split(/[\\/]/).pop() ?? '');

/** Judges the text from the first nativ-looking word on, whatever flags the wrapper has before it. */
function verbFromNativWord(words: string[], stopAtFile: boolean, verbs: ReadonlySet<string>): string | null {
  const at = words.findIndex(isNativWord);
  if (at < 0) return null;
  const file = stopAtFile ? words.findIndex((w) => SCRIPT_FILE_FLAG_RE.test(w)) : -1;
  if (file >= 0 && file < at) return null;
  return architectVerb(words.slice(at).join(' '), verbs);
}

/** bash, sh, cmd and PowerShell run the command after any flags: -NoProfile, /d /c, -lc. */
function shellWrapperVerb(words: string[], verbs: ReadonlySet<string>): string | null {
  return verbFromNativWord(words, true, verbs);
}

/** Start-Process runs nativ when it is the program; -ArgumentList may be a comma list. */
function startProcessVerb(words: string[], verbs: ReadonlySet<string>): string | null {
  const flat = words.join(' ').replace(/,/g, ' ').split(/\s+/).map((w) => w.replace(/^['"]+|['"]+$/g, ''));
  return verbFromNativWord(flat, false, verbs);
}

/** Drops env assignments and flags after env or npx so the wrapped command leads. */
function skipWrapperArgs(words: string[], program: string): string {
  const rest = [...words];
  const isSkippable = (w: string) => w.startsWith('-') || (program === 'env' && /^\w+=/.test(w));
  while (rest.length && isSkippable(rest[0])) rest.shift();
  return rest.join(' ');
}

function denyOutput(reason: string): Record<string, unknown> {
  const output = { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason };
  return { hookSpecificOutput: output };
}

function askOutput(reason: string): Record<string, unknown> {
  const output = { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: reason };
  return { hookSpecificOutput: output };
}

const SHELL_WRITE_VERB_RE =
  /\b(tee|cp|mv|rm|touch|ln|Out-File|Set-Content|Add-Content|Remove-Item|Move-Item|Copy-Item)\b|\bsed\s+-\S*i/i;

function escapeRe(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const IS_WIN = process.platform === 'win32';
const flatten = (text: string): string => {
  const flat = text.replace(/\\/g, '/');
  return IS_WIN ? flat.toLowerCase() : flat;
};

export interface HomeHit {
  area: 'projects' | 'worktrees';
  id: string;
  /** Credentials: local settings files, keys and certificates. */
  secret: boolean;
}

/** Judges a path by string prefix against the nativ home; no disk access. */
export function homeStateHit(filePath: string, home: string): HomeHit | null {
  const abs = flatten(path.resolve(filePath));
  const base = flatten(path.resolve(home)).replace(/\/+$/, '');
  for (const area of ['projects', 'worktrees'] as const) {
    const prefix = `${base}/${area}/`;
    if (!abs.startsWith(prefix)) continue;
    const parts = abs.slice(prefix.length).split('/');
    if (!parts[0]) return null;
    const name = parts[parts.length - 1];
    const keyFile = name.endsWith('.key') || name.endsWith('.pem');
    const localJson = area === 'projects' && parts[1] === 'local' && name.endsWith('.local.json');
    return { area, id: parts[0], secret: keyFile || localJson };
  }
  return null;
}

/** Shell text naming a project folder of the home with a write verb or redirect. */
export function homeShellWriteReason(command: string, home: string): string | null {
  const dir = flatten(path.join(home, 'projects'));
  const flat = flatten(command);
  if (!flat.includes(dir)) return null;
  const redirect = new RegExp(`>>?\\s*['"]?${escapeRe(dir)}`).test(flat);
  if (!redirect && !SHELL_WRITE_VERB_RE.test(command)) return null;
  return 'nativ state enforcement: a shell command may not write into a project folder of the ' +
    'nativ home. Use nativ commands, or ask the human.';
}

/**
 * Text check only: a command naming the state folder by its full path with a write verb or a
 * redirect. A path built from variables or encoded slips past it (a recorded residual risk).
 */
export function stateShellWriteReason(command: string, root: string): string | null {
  const loc = resolveState(root);
  const flat = command.replace(/\\/g, '/');
  for (const dir of [loc.stateDir, loc.settingsDir]) {
    const forms = [dir.replace(/\\/g, '/'), dir];
    const named = forms.some((f) => flat.includes(f.replace(/\\/g, '/')) || command.includes(f));
    if (!named) continue;
    const redirect = new RegExp(`>>?\\s*['"]?${escapeRe(dir.replace(/\\/g, '/'))}`, 'i').test(flat);
    if (redirect || SHELL_WRITE_VERB_RE.test(command)) {
      return `nativ state enforcement: a shell command may not write into the state folder (${dir}). ` +
        'Use nativ commands, or ask the human.';
    }
  }
  return homeShellWriteReason(command, resolveStateHome());
}

function shellVerb(command: string, verbs: ReadonlySet<string>): string | null {
  // PowerShell line continuation, and @( as plain grouping
  const joined = command.replace(/`\r?\n\s*/g, ' ').replace(/@\(/g, ' ');
  const segments = joined.split(/&&|\|\||[;|&\n()`]/);
  return segments.map((seg) => architectVerb(seg, verbs)).find(Boolean) ?? null;
}

/** Denies plan edit and escalation resolve from anyone but the architect, in every mode. */
function checkArchitectVerbs(p: Record<string, unknown>): Record<string, unknown> | null {
  const input = p.tool_input as { command?: unknown } | null;
  const command = input && typeof input.command === 'string' ? input.command : '';
  if (!ARCHITECT_FAST_RE.test(command)) return null;
  const verb = shellVerb(command, ARCHITECT_VERBS);
  if (!verb) return null;
  const role = callerRole(p);
  if (role === ARCHITECT_ROLE || role === `nativ:${ARCHITECT_ROLE}`) return null;
  const reason = `nativ role enforcement: only the architect may run "nativ ${verb}". ` +
    'Use "nativ plan propose" to suggest the change instead.';
  return denyOutput(reason);
}

function callerRole(p: Record<string, unknown>): string {
  const agentType = typeof p.agent_type === 'string' ? p.agent_type.trim() : '';
  return agentType || process.env[ROLE_ENV]?.trim() || '';
}

/** Denies a task agent's shell command that works outside its worktree. */
function checkShellEscape(p: Record<string, unknown>, fallbackCwd?: string): WriteCheckResult | null {
  const input = p.tool_input as { command?: unknown } | null;
  const command = input && typeof input.command === 'string' ? input.command : '';
  if (!command) return null;
  const cwd = typeof p.cwd === 'string' && p.cwd ? p.cwd : fallbackCwd ?? process.cwd();
  const role = callerRole(p);
  const writer = isTaskWriter(cwd, resolveMainRoot(cwd), role);
  return checkWorktreeShell(command, cwd, writer);
}

/** Denies skills map and unmap from any role but the PM (empty role) or the architect. */
function checkPmVerbs(p: Record<string, unknown>): Record<string, unknown> | null {
  const input = p.tool_input as { command?: unknown } | null;
  const command = input && typeof input.command === 'string' ? input.command : '';
  if (!PM_FAST_RE.test(command)) return null;
  const verb = shellVerb(command, PM_VERBS);
  if (!verb) return null;
  const role = callerRole(p);
  if (!role || role === ARCHITECT_ROLE || role === `nativ:${ARCHITECT_ROLE}`) return null;
  const reason = `nativ role enforcement: only the PM may change the skill map ("nativ ${verb}"). ` +
    'A worker should ask the PM.';
  return denyOutput(reason);
}

/** The role's table id and its plugin-prefixed name; throws when the table has no such row. */
function roleNames(id: string): Set<string> {
  const row = ROLE_TABLE.find((r) => r.id === id);
  if (!row) throw new Error(`role table has no ${id} row`);
  return new Set([row.id, `nativ:${row.id}`]);
}

const RESEARCHER_ROLES = roleNames('researcher');
const DOCUMENTER_ROLES = roleNames('documenter');

/** Researchers write nothing; documenters write only doc paths. Denied in every mode. */
function checkRoleScope(role: string, filePath: string, cwd: string, toolName: string): WriteCheckResult | null {
  const isResearcher = RESEARCHER_ROLES.has(role);
  if (!isResearcher && !DOCUMENTER_ROLES.has(role)) return null;
  const root = resolveProjectRoot(cwd);
  const relPath = toProjectRelative(root, filePath, cwd);
  if (!isResearcher && relPath !== null && isDocPath(relPath)) {
    return { decision: 'allow', mode: 'block', root, relPath, taskIds: [] };
  }
  const reason = isResearcher
    ? `the researcher role is read-only and may not use ${toolName}. Report findings in the final message.`
    : 'the documenter role may only change documentation (README, CHANGELOG, root *.md, docs/), ' +
      `not ${relPath ?? filePath}.`;
  return { decision: 'deny', mode: 'block', rule: 'role_scope', reason, root, relPath, taskIds: [] };
}

/**
 * Turns a PreToolUse payload into the hook's answer. Warn adds context for the model; block denies the call.
 * Malformed or unrecognized payloads yield no output, which Claude Code treats as "no opinion".
 */
export function evaluateHookPayload(
  payload: unknown,
  options: { mode?: EnforcementMode; role?: string; fallbackCwd?: string } = {},
): HookCheck {
  if (!payload || typeof payload !== 'object') return { output: null, result: null };
  const p = payload as Record<string, unknown>;
  if (p.tool_name === 'Bash' || p.tool_name === 'PowerShell') {
    const verbs = checkArchitectVerbs(p) ?? checkPmVerbs(p);
    if (verbs) return { output: verbs, result: null };
    const escape = checkShellEscape(p, options.fallbackCwd);
    if (!escape?.reason) return { output: null, result: null };
    return { output: denyOutput(escape.reason), result: escape };
  }
  if (typeof p.tool_name !== 'string' || !WRITE_TOOLS.has(p.tool_name)) return { output: null, result: null };

  const filePath = extractWritePath(p.tool_input);
  if (!filePath) return { output: null, result: null };

  const cwd = typeof p.cwd === 'string' && p.cwd ? p.cwd : options.fallbackCwd ?? process.cwd();
  // Inside a subagent Claude Code adds agent_type (the agent's name) to the payload; the main session has none.
  // That identity outranks NATIV_ROLE, so a worker spawned from an architect session is still judged as a worker.
  const agentType = typeof p.agent_type === 'string' && p.agent_type.trim() ? p.agent_type.trim() : undefined;
  const scoped = checkRoleScope((agentType ?? '').toLowerCase(), filePath, cwd, p.tool_name);
  const role = options.role ?? agentType;
  const session = typeof p.session_id === 'string' && p.session_id ? p.session_id : undefined;
  const result = scoped ?? checkWrite({ filePath, toolName: p.tool_name, cwd, role, mode: options.mode, session });
  if (result.decision === 'allow') return { output: null, result };

  const reason = `nativ role enforcement: ${result.reason}`;
  if (result.decision === 'deny') {
    return { output: denyOutput(reason), result };
  }
  if (result.decision === 'ask') {
    return { output: askOutput(reason), result };
  }
  return {
    output: {
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        additionalContext: `${reason} (warning only; enforcement is in warn mode)`,
      },
    },
    result,
  };
}

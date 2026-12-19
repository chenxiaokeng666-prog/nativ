import fs from 'node:fs';
import path from 'node:path';
import { ROLE_ENV, loadEnforcementMode, parseJsonLoose } from '../enforcement.js';
import { resolveProjectRoot } from '../root-resolver.js';
import { ROLE_TABLE, resolveGitMainRoot, resolveState, statePath, readProjectId } from '../../modules/state/index.js';
import { loadEscalationFile } from '../../governor/store.js';
import { DEFAULT_STALE_HOURS, claimAgeHours, isStaleClaim } from '../task-claims.js';
import { resolveRole } from '../model-routing.js';
import type { SettingsRole } from '../settings/schema.js';
import { detectDialect, formatHookAnswer, isCursorPayload } from '../hooks/dialect.js';
import { normalizeHookInput } from '../hooks/dialect.js';
import { recordConversation } from '../hooks/conversation-map.js';
import { buildPlaybook } from './pm-playbook.js';
import { directiveText } from './directive.js';
import { isPartEnabled, loadSettings } from '../../modules/settings/index.js';

interface PlanTask {
  id: string;
  title: string;
  status: string;
  dependencies: string[];
  targetFiles: string[];
  claimedAt?: string;
}

function readPlanTasks(root: string): PlanTask[] {
  try {
    const plan = parseJsonLoose<{ milestones?: Array<{ tasks?: Array<Partial<PlanTask>> }> }>(
      fs.readFileSync(statePath(resolveState(root), 'plan'), 'utf8'),
    );
    const tasks: PlanTask[] = [];
    for (const milestone of plan.milestones ?? []) {
      for (const t of milestone.tasks ?? []) {
        if (typeof t.id === 'string') {
          tasks.push({
            id: t.id,
            title: typeof t.title === 'string' ? t.title : '',
            status: typeof t.status === 'string' ? t.status : 'pending',
            dependencies: Array.isArray(t.dependencies) ? t.dependencies : [],
            targetFiles: Array.isArray(t.targetFiles) ? t.targetFiles : [],
            ...(typeof t.claimedAt === 'string' ? { claimedAt: t.claimedAt } : {}),
          });
        }
      }
    }
    return tasks;
  } catch {
    return [];
  }
}

/** Pending escalations and blocked tasks, so a fresh session resumes where the last one stopped. */
function openItems(root: string, tasks: PlanTask[]): string | null {
  let pending = 0;
  try {
    const file = loadEscalationFile(root, path.basename(root));
    pending = file.escalations.filter((e) => e?.status === 'pending_review').length;
  } catch {
    // An unreadable escalation file must not hide the rest of the orientation.
  }
  const blocked = tasks.filter((t) => t.status === 'blocked').map((t) => t.id);
  const stale = tasks.filter((t) => isStaleClaim(t, DEFAULT_STALE_HOURS));
  if (!pending && !blocked.length && !stale.length) return null;
  const parts = [];
  if (blocked.length) {
    const more = blocked.length > 5 ? ` +${blocked.length - 5}` : '';
    parts.push(`blocked: ${blocked.slice(0, 5).join(', ')}${more}`);
  }
  if (stale.length) {
    const list = stale.slice(0, 5).map((t) => `${t.id} (${Math.floor(claimAgeHours(t) ?? 0)}h)`).join(', ');
    parts.push(`stale in_progress: ${list}: run \`nativ task reclaim\``);
  }
  if (pending) {
    parts.push(
      `${pending} escalation(s) pending: run \`nativ_triage\` (or \`nativ triage --all --apply --json\`)`,
    );
  }
  return `Open: ${parts.join('; ')}.`;
}

// Roles with an agent file, in table order.
const TABLE_ROLES = ROLE_TABLE
  .filter((entry) => entry.kind === 'harness' && entry.agentFile)
  .map((entry) => entry.id as SettingsRole);

/** One line per role from settings; one error line when the settings are invalid. */
function roleTable(root: string): string {
  try {
    const rows = TABLE_ROLES.map((name) => {
      const { provider, model, effort } = resolveRole(root, name);
      return `${name}: ${provider}, ${model ?? 'provider default'}, ${effort ?? 'provider default'}`;
    });
    return ['Role models (provider, model, effort):', ...rows].join('\n');
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return `Role models unavailable: ${reason.split('\n')[0]}`;
  }
}

/** The parts setting; invalid settings keep every part on, and the role line reports the error. */
function enabledPartsSetting(root: string): string[] | undefined {
  try {
    return loadSettings(root).parts;
  } catch {
    return undefined;
  }
}

/** One line while an owner delegation is active; null when none, expired or revoked. */
export function delegationLine(root: string, now: Date = new Date()): string | null {
  // Read directly: setup may not import the governance module that writes this file.
  let record: { by?: unknown; until?: unknown; scope?: unknown };
  try {
    record = JSON.parse(fs.readFileSync(statePath(resolveState(root), 'delegation'), 'utf8'));
  } catch {
    return null;
  }
  if (typeof record.by !== 'string' || typeof record.until !== 'string') return null;
  const until = new Date(record.until).getTime();
  if (Number.isNaN(until) || now.getTime() >= until) return null;
  const scope = Array.isArray(record.scope) ? record.scope.join(', ') : '';
  return `Delegation active until ${record.until}, granted by ${record.by}, scope: ${scope}.`;
}

const IN_TREE_LINE = 'nativ state lives inside this repo: run `nativ migrate --auto` to move it out of the tree.';

/** One line for a git repo nativ does not know yet; writes nothing. */
function unregisteredLine(root: string): string | null {
  if (!resolveGitMainRoot(root)) return null;
  if (readProjectId(root)) return null;
  return 'This repo is not set up with nativ: run `nativ init` to create its workflow state outside the repo.';
}

/** A few lines of orientation for a new Claude Code session, or null when this is not a nativ project. */
export function buildSessionContext(cwd: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const root = resolveProjectRoot(cwd);
  const state = resolveState(root);
  if (!fs.existsSync(statePath(state, 'plan'))) return unregisteredLine(root);

  const tasks = readPlanTasks(root);
  const active = tasks.filter((t) => t.status === 'in_progress');
  const done = new Set(tasks.filter((t) => t.status === 'completed').map((t) => t.id));
  const next = tasks.find((t) => t.status === 'pending' && t.dependencies.every((d) => done.has(d)));
  const role = (env[ROLE_ENV] ?? '').trim().toLowerCase() || 'project manager';

  const lines = [
    'nativ project (role-based workflow).',
    `Session role: ${role}. Enforcement: ${loadEnforcementMode(root)}. ` +
      "Writes outside the task's targetFiles are flagged; .ai/ is architect-only.",
  ];
  if (active.length) {
    for (const t of active) {
      const targets = t.targetFiles.join(', ') || 'none';
      lines.push(`In progress: ${t.id} "${t.title}" (targetFiles: ${targets})`);
    }
  } else if (next) {
    lines.push(`Next available task: ${next.id} "${next.title}". Run \`nativ task next\` to load its context.`);
  } else {
    lines.push('No task is in progress or ready.');
  }
  const open = openItems(root, tasks);
  if (open) lines.push(open);
  const delegation = delegationLine(root);
  if (delegation) lines.push(delegation);
  if (state.mode === 'legacy') lines.push(IN_TREE_LINE);
  lines.push(
    'Prefer the nativ_* MCP tools (or the `nativ` CLI). ' +
      'Do not edit .ai/ directly: escalate contract gaps with `nativ task escalate`.',
  );
  if (role === 'project manager') {
    const parts = enabledPartsSetting(root);
    if (isPartEnabled(parts, 'roles')) lines.push('', roleTable(root));
    lines.push('', buildPlaybook(parts));
    lines.push('', directiveText().trimEnd());
  }
  return lines.join('\n');
}

/** Marks the plugin's copy of the hook so it can stay silent when the project has its own. */
export const FROM_PLUGIN_FLAG = '--from-plugin';

export interface SessionContextOptions {
  /** Set by the plugin's hook: stay silent when the project already runs the hook. */
  fromPlugin?: boolean;
  /** The CLI's hook dialect; when unset it is detected from `payload`, else claude. */
  dialect?: string;
  /** The parsed hook payload from stdin, when the caller read one. */
  payload?: unknown;
}

/** True when .claude/settings.json already runs `nativ hook context` without the plugin flag. */
export function projectHasNativSessionHook(root: string): boolean {
  let settings: { hooks?: { SessionStart?: Array<{ hooks?: Array<{ command?: unknown }> }> } };
  try {
    settings = parseJsonLoose<typeof settings>(fs.readFileSync(path.join(root, '.claude', 'settings.json'), 'utf8'));
  } catch {
    return false;
  }
  const commands = (settings.hooks?.SessionStart ?? []).flatMap((group) => group.hooks ?? []);
  return commands.some(({ command }) => {
    if (typeof command !== 'string' || command.includes(FROM_PLUGIN_FLAG)) return false;
    return /\bhook context\b/.test(command) && /nativ|cli\.js/.test(command);
  });
}

/** Records the Antigravity conversation against its task; a failure never blocks the briefing. */
function mapConversation(cwd: string, payload: unknown): void {
  try {
    const input = normalizeHookInput('antigravity', payload);
    if (!input?.session) return;
    const agentId = process.env.NATIV_AGENT_ID;
    recordConversation(resolveProjectRoot(cwd), input.session, input.cwd || cwd, agentId);
  } catch {
    // Mapping is best effort.
  }
}

/** `nativ hook context`: prints the SessionStart hook output. Never throws and always prints valid JSON or nothing. */
export function runSessionContext(
  targetDirArg?: string,
  write: (text: string) => void = (t) => process.stdout.write(t),
  options: SessionContextOptions = {},
): void {
  try {
    const cwd = targetDirArg ? path.resolve(targetDirArg) : process.env.CLAUDE_PROJECT_DIR || process.cwd();
    // With both installs, the project hook prints the orientation and the plugin's copy stays quiet.
    if (options.fromPlugin && projectHasNativSessionHook(resolveProjectRoot(cwd))) return;
    const context = buildSessionContext(cwd);
    if (!context) return;
    const dialect = isCursorPayload(options.payload) ? 'cursor' : options.dialect ?? detectDialect(options.payload);
    if (dialect === 'antigravity') mapConversation(cwd, options.payload);
    const line = formatHookAnswer(dialect, { kind: 'context', text: context, event: 'session-start' });
    if (line) write(line);
  } catch {
    // Orientation is a convenience; a failure must never disturb session start.
  }
}

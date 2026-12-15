import fs from 'node:fs';
import path from 'node:path';
import { parseJsonLoose } from './enforcement.js';
import { resolveState, statePath } from '../modules/state/index.js';
import {
  buildDesiredConfig,
  getTemplatesDir,
  planTemplateFile,
  resolveCliInvocation,
  SETUP_CLI_BINARIES,
} from './setup-assets.js';
import { nativHookGroups } from './setup/config-merger.js';
import { geminiHookGroups } from './setup/gemini-hooks.js';
import { cursorHookGroups, CURSOR_HOOKS_FILE } from './setup/cursor-hooks.js';
import { OPENCODE_PLUGIN_FILE, isNativOpencodePlugin, renderOpencodePlugin } from './setup/opencode-plugin.js';
import { codexHookGroups } from './setup/codex-hooks.js';
import { canonicalRole, listLearnings, loadLearnings } from './learnings.js';
import { loadPlanChanges } from './plan-changes.js';

/**
 * nativ · Checks that the harness itself is intact: nothing switches the guardrails off, no secret
 * sits in a file agents read, every role a task names has a guide. Findings never include a secret.
 */

export type CheckStatus = 'ok' | 'warn' | 'fail' | 'info';

export interface IntegrityFinding {
  id: string;
  status: CheckStatus;
  message: string;
  /** `guardrail` and `secret` findings decide whether doctor may report the harness as clean. */
  category: 'guardrail' | 'secret' | 'roles' | 'learnings' | 'specs' | 'style' | 'plans' | 'hooks';
}

/** Well-known credential shapes only; loose `password=` matches would flag every doc that mentions one. */
const SECRET_SHAPES: Array<{ kind: string; pattern: RegExp; severity: 'fail' | 'warn' }> = [
  { kind: 'private key', pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, severity: 'fail' },
  { kind: 'Anthropic or OpenAI key', pattern: /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}/, severity: 'fail' },
  { kind: 'GitHub token', pattern: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/, severity: 'fail' },
  { kind: 'AWS access key', pattern: /\bAKIA[0-9A-Z]{16}\b/, severity: 'fail' },
  { kind: 'Google API key', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/, severity: 'fail' },
  { kind: 'JSON web token', pattern: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/, severity: 'fail' },
  // A placeholder such as user:password@localhost also matches, so this one only warns.
  {
    kind: 'connection string with a password',
    pattern: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@"']*:[^\s@"'$<{/]+@/i,
    severity: 'warn',
  },
];

const SETTINGS_FILES = ['.claude/settings.json', '.claude/settings.local.json'];
const AGENT_READ_FILES = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.mcp.json', ...SETTINGS_FILES];
const AGENT_READ_DIRS = ['.claude/agents'];
const SCANNED_EXT = new Set(['.md', '.json', '.html', '.txt', '.yaml', '.yml']);
const MAX_SCAN_BYTES = 1_000_000;

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function listFiles(dir: string, out: string[] = []): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(full, out);
    else if (e.isFile() && SCANNED_EXT.has(path.extname(e.name).toLowerCase())) out.push(full);
  }
  return out;
}

function checkGuardrailOverrides(root: string): IntegrityFinding[] {
  const findings: IntegrityFinding[] = [];
  const add = (id: string, status: CheckStatus, message: string) =>
    findings.push({ id, status, message, category: 'guardrail' });
  for (const rel of SETTINGS_FILES) {
    const text = readText(path.join(root, rel));
    if (!text?.trim()) continue;
    let settings: any;
    try {
      settings = parseJsonLoose(text);
    } catch {
      const message = `${rel} is not valid JSON, so its guardrail settings could not be checked.`;
      add(`guardrail:${rel}:unreadable`, 'warn', message);
      continue;
    }
    if (settings?.disableAllHooks === true) {
      const message = `${rel} sets disableAllHooks, so the enforcement hook never runs. Remove it.`;
      add(`guardrail:${rel}:hooks`, 'fail', message);
    }
    if (settings?.permissions?.defaultMode === 'bypassPermissions') {
      const message = `${rel} sets bypassPermissions, so writes to nativ state `
        + 'and settings no longer ask a human first.';
      add(`guardrail:${rel}:bypass`, 'warn', message);
    }
  }
  return findings;
}

function scanFile(root: string, file: string): IntegrityFinding[] {
  try {
    if (fs.statSync(file).size > MAX_SCAN_BYTES) return [];
  } catch {
    return [];
  }
  const lines = (readText(file) ?? '').split(/\r?\n/);
  const rel = path.relative(root, file).split(path.sep).join('/');
  const findings: IntegrityFinding[] = [];
  for (const shape of SECRET_SHAPES) {
    const line = lines.findIndex((l) => shape.pattern.test(l));
    if (line < 0) continue;
    findings.push({
      id: `secret:${rel}:${shape.kind}`,
      status: shape.severity,
      category: 'secret',
      message: `${rel}:${line + 1} looks like a ${shape.kind}. Agents read this file; `
        + 'move the value to .env and reference it.',
    });
  }
  return findings;
}

function checkSecrets(root: string): IntegrityFinding[] {
  const loc = resolveState(root);
  const files = [
    ...AGENT_READ_FILES.map((rel) => path.join(root, rel)),
    statePath(loc, 'config'),
    ...AGENT_READ_DIRS.flatMap((rel) => listFiles(path.join(root, rel))),
    ...listFiles(loc.stateDir),
  ];
  return files.flatMap((file) => scanFile(root, file));
}

function plannedRoles(root: string): string[] {
  try {
    const plan = parseJsonLoose<{ milestones?: Array<{ tasks?: Array<{ assignedSubagent?: unknown }> }> }>(
      readText(statePath(resolveState(root), 'plan')) ?? '{}',
    );
    const roles = (plan.milestones ?? []).flatMap((m) => (Array.isArray(m?.tasks) ? m.tasks : []))
      .map((t) => t?.assignedSubagent)
      .filter((r): r is string => typeof r === 'string');
    return [...new Set(roles)];
  } catch {
    return [];
  }
}

function checkMissingRoleGuides(root: string): IntegrityFinding[] {
  const guidesDir = statePath(resolveState(root), 'subagentsDir');
  const missing = plannedRoles(root).filter((role) => {
    const guide = canonicalRole(role) ?? role;
    return !/^[\w-]+$/.test(guide) || !fs.existsSync(path.join(guidesDir, `${guide}.md`));
  });
  if (!missing.length) return [];
  return [{
    id: 'role-guides:missing',
    status: 'warn',
    category: 'roles',
    message: `Tasks name roles with no role guide: ${missing.sort().join(', ')}. `
      + 'Their workers start without one.',
  }];
}

function checkEditedRoleGuides(root: string, templatesDir: string): IntegrityFinding[] {
  const edited: string[] = [];
  for (const file of listFiles(path.join(templatesDir, 'dot-ai', 'subagents'))) {
    const name = path.basename(file);
    const existing = readText(path.join(statePath(resolveState(root), 'subagentsDir'), name));
    if (existing === null) continue;
    if (planTemplateFile(existing, readText(file) ?? '', `subagents/${name}`).action === 'skipped') edited.push(name);
  }
  if (!edited.length) return [];
  const message = `Role guides edited by hand (nativ update keeps them as they are): ${edited.sort().join(', ')}`;
  return [{ id: 'role-guides:edited', status: 'info', category: 'roles', message }];
}

function checkLearnings(root: string): IntegrityFinding[] {
  const findings: IntegrityFinding[] = [];
  const waiting = listLearnings(root, { status: 'proposed' }).length;
  if (waiting) {
    const noun = waiting === 1 ? 'lesson waits' : 'lessons wait';
    const message = `${waiting} proposed ${noun} for approval: nativ learn list --status proposed`;
    findings.push({ id: 'learnings', status: 'info', category: 'learnings', message });
  }
  if (loadLearnings(root).unreadable) {
    findings.push({
      id: 'learnings:unreadable',
      status: 'warn',
      category: 'learnings',
      message: '.ai/learnings.json cannot be read, so workers receive no lessons and new ones cannot be '
        + 'proposed. Fix the JSON or move the file.',
    });
  }
  return findings;
}

function checkPlanChanges(root: string): IntegrityFinding[] {
  const findings: IntegrityFinding[] = [];
  const { changes, unreadable } = loadPlanChanges(root);
  const waiting = changes.filter((c) => c.status === 'proposed').length;
  if (waiting) {
    const message = `${waiting} plan changes wait for review: nativ review`;
    findings.push({ id: 'plan-changes', status: 'info', category: 'plans', message });
  }
  if (unreadable) {
    findings.push({
      id: 'plan-changes:unreadable',
      status: 'warn',
      category: 'plans',
      message: '.ai/plan_changes.json cannot be read, so proposed plan changes cannot be reviewed. '
        + 'Fix the JSON or move the file.',
    });
  }
  return findings;
}

function checkDesignProfile(specs: string | null): IntegrityFinding[] {
  if (specs === null || /^##\s+Design Profile\b/m.test(specs)) return [];
  return [{
    id: 'specs:design-profile',
    status: 'info',
    category: 'specs',
    message: '.ai/ui_specs.md has no Design Profile section. Ask the architect to add it from the '
      + 'current nativ template (templates/dot-ai/ui_specs.md).',
  }];
}

function checkTasteBundle(root: string, templatesDir: string): IntegrityFinding[] {
  const mk = (message: string): IntegrityFinding[] =>
    [{ id: 'design:taste-bundle', status: 'info', category: 'specs', message }];
  const dir = path.join(statePath(resolveState(root), 'designDir'), 'taste');
  if (!fs.existsSync(dir)) {
    return mk('The design bundle .ai/design/taste/ is missing. Run `nativ update` to install it.');
  }
  const differs = ['LICENSE', 'v1/SKILL.md', 'v2/SKILL.md'].filter((rel) => {
    const want = readText(path.join(templatesDir, 'design', 'taste', rel));
    const have = readText(path.join(dir, rel));
    return want !== null && (have === null || have.replace(/\r/g, '') !== want.replace(/\r/g, ''));
  });
  if (!differs.length) return [];
  return mk(`Design bundle files differ from the nativ package: ${differs.join(', ')}. `
    + 'Run `nativ update` (or `nativ update --force` to replace edited ones).');
}

function checkUiSpecs(root: string, templatesDir: string): IntegrityFinding[] {
  const specs = readText(statePath(resolveState(root), 'uiSpecs'));
  return [...checkDesignProfile(specs), ...checkTasteBundle(root, templatesDir)];
}

export function checkHarnessIntegrity(root: string, options: { templatesDir?: string } = {}): IntegrityFinding[] {
  const findings = [
    ...checkGuardrailOverrides(root),
    ...checkSecrets(root),
    ...checkMissingRoleGuides(root),
    ...checkEditedRoleGuides(root, options.templatesDir ?? getTemplatesDir()),
    ...checkLearnings(root),
    ...checkPlanChanges(root),
    ...checkUiSpecs(root, options.templatesDir ?? getTemplatesDir()),
  ];
  if (!findings.some((f) => f.category === 'guardrail' || f.category === 'secret')) {
    const message = 'No guardrail overrides and no secrets in files agents read';
    findings.unshift({ id: 'integrity', status: 'ok', category: 'guardrail', message });
  }
  return findings;
}

type HookGroups = Record<string, { kind: string }[]>;

interface CliHookSpec {
  name: string;
  label: string;
  file: string;
  wanted: HookGroups;
  /** Plain sentence shown after the hook kinds, when the CLI needs one more step. */
  note?: string;
}

/** Hook commands under one event: matcher groups (Claude, Gemini, Codex) or flat entries (Cursor). */
function commandsOf(groups: unknown): string[] {
  if (!Array.isArray(groups)) return [];
  const list = groups.flatMap((g) => (g && Array.isArray(g.hooks) ? g.hooks : [g]));
  return list.map((h) => (h && typeof h.command === 'string' ? h.command : ''));
}

function missingHookKinds(file: string, wanted: HookGroups): string[] | null {
  let json: { hooks?: Record<string, unknown> };
  try {
    json = parseJsonLoose(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
  const missing = new Set<string>();
  for (const [event, wants] of Object.entries(wanted)) {
    const commands = commandsOf(json.hooks?.[event]);
    for (const { kind } of wants) {
      if (!commands.some((c) => new RegExp(`hook ${kind}\\b`).test(c))) missing.add(kind);
    }
  }
  return [...missing];
}

function cliHookFinding(root: string, spec: CliHookSpec): IntegrityFinding {
  const id = `hooks:${spec.name}`;
  const base = { id, category: 'hooks' as const };
  const missing = missingHookKinds(path.join(root, spec.file), spec.wanted);
  if (missing === null) {
    const fix = `Run \`nativ update --cli ${spec.name}\`.`;
    return { ...base, status: 'warn', message: `${spec.label}: ${spec.file} is missing or unreadable. ${fix}` };
  }
  if (missing.length) {
    const fix = `Run \`nativ update --cli ${spec.name}\` to add them.`;
    return { ...base, status: 'warn', message: `${spec.label}: nativ hooks missing (${missing.join(', ')}). ${fix}` };
  }
  const kinds = [...new Set(Object.values(spec.wanted).flatMap((w) => w.map((x) => x.kind)))];
  return { ...base, status: 'ok', message: `${spec.label}: nativ hooks present (${kinds.join(', ')})` };
}

/** Per installed CLI: each nativ hook kind in its config file, plus the extra step some CLIs need. */
export function checkCliHooks(root: string, hasBinary: (name: string) => boolean): IntegrityFinding[] {
  const desired = buildDesiredConfig(resolveCliInvocation({ hasBinary }));
  const specs: CliHookSpec[] = [
    { name: 'claude', label: 'Claude Code', file: '.claude/settings.json', wanted: nativHookGroups(desired) },
    { name: 'gemini', label: 'Gemini CLI', file: '.gemini/settings.json', wanted: geminiHookGroups(desired) },
    { name: 'codex', label: 'Codex CLI', file: '.codex/hooks.json', wanted: codexHookGroups(desired) },
    { name: 'cursor', label: 'Cursor', file: CURSOR_HOOKS_FILE, wanted: cursorHookGroups(desired) },
  ];
  const findings: IntegrityFinding[] = [];
  for (const spec of specs) {
    const binary = spec.name === 'claude' ? 'claude' : SETUP_CLI_BINARIES[spec.name];
    if (!hasBinary(binary)) {
      const message = `${spec.label} is not installed, so its hooks were skipped`;
      findings.push({ id: `hooks:${spec.name}`, category: 'hooks', status: 'info', message });
      continue;
    }
    findings.push(cliHookFinding(root, spec));
  }
  if (hasBinary(SETUP_CLI_BINARIES.codex)) {
    const message = "Codex ignores this project's hooks until you trust it: run codex, type /hooks and choose Trust.";
    findings.push({ id: 'hooks:codex-trust', category: 'hooks', status: 'info', message });
  }
  if (hasBinary(SETUP_CLI_BINARIES.gemini)) {
    const message = 'Gemini documents no hooks-on switch, so nativ cannot check that Gemini runs its hooks.';
    findings.push({ id: 'hooks:gemini-enabled', category: 'hooks', status: 'info', message });
  }
  findings.push(opencodeFinding(root, desired, hasBinary));
  return findings;
}

/** OpenCode gets a generated plugin, not a hook config: present, nativ's, and written for this install. */
function opencodeFinding(
  root: string, desired: ReturnType<typeof buildDesiredConfig>, hasBinary: (name: string) => boolean,
): IntegrityFinding {
  const base = { id: 'hooks:opencode', category: 'hooks' as const };
  if (!hasBinary(SETUP_CLI_BINARIES.opencode)) {
    return { ...base, status: 'info', message: 'OpenCode is not installed, so its hooks were skipped' };
  }
  let text: string | null = null;
  try {
    text = fs.readFileSync(path.join(root, OPENCODE_PLUGIN_FILE), 'utf8');
  } catch {
    // Missing: reported below.
  }
  const fix = 'Run `nativ update --cli opencode`.';
  if (!isNativOpencodePlugin(text)) {
    const what = text === null ? 'is missing' : 'is not the plugin nativ generates';
    return { ...base, status: 'warn', message: `OpenCode: ${OPENCODE_PLUGIN_FILE} ${what}. ${fix}` };
  }
  if (text !== renderOpencodePlugin(desired)) {
    return { ...base, status: 'warn', message: `OpenCode: ${OPENCODE_PLUGIN_FILE} is from another nativ install. ${fix}` };
  }
  return { ...base, status: 'ok', message: 'OpenCode: nativ plugin present (check, event)' };
}

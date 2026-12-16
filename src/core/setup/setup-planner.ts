import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MCP_SERVER_NAME,
  AGENT_FILES,
  AssetChange,
  CliInvocation,
  SetupOptions,
  SetupPlan,
  SetupResult,
  resolveCliInvocation,
  isMachineBoundPath,
  stampManaged,
  managedState,
} from './types.js';
import {
  buildDesiredConfig,
  mergeClaudeSettings,
  mergeMcpConfig,
  isObject,
  Json,
} from './config-merger.js';
import { mergeGeminiSettings } from './gemini-hooks.js';
import { CURSOR_HOOKS_FILE, mergeCursorHooks } from './cursor-hooks.js';
import { OPENCODE_PLUGIN_FILE, isNativOpencodePlugin, renderOpencodePlugin } from './opencode-plugin.js';
import { mergeAntigravityHooks } from './antigravity-hooks.js';
import { CODEX_MCP_TRUST_NOTE, CODEX_TRUST_NOTE, mergeCodexHooks } from './codex-hooks.js';
import { CODEX_CONFIG_FILE, mergeCodexMcp } from './codex-mcp.js';
import { applyBlock, listGeneratedPaths, trackedNativPaths } from './gitignore-block.js';
import type { GitVisibility } from './gitignore-block.js';
import { loadEnforcementMode, parseJsonLoose } from '../enforcement.js';
import { loadSettings } from '../settings/load.js';
import { settingsWrite } from '../../modules/settings/index.js';
import { LEGACY_DIRS, STATE_NAMES, resolveState } from '../../modules/state/index.js';
import { excludeFilePath } from './git-exclude.js';
import { planAgentFiles, readManagedHistory } from './agent-files.js';
import { pluginInstalled } from './claude-plugin.js';
import type { SettingsRole } from '../settings/schema.js';

// The user-level deny mirror is offered by `init`, through the setup module.
export { applyUserDenyMirror, planUserDenyMirror } from './user-settings.js';
// The doctor's plugin check reads the same user settings, through the setup module.
export { pluginInstalled };

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function getTemplatesDir(): string {
  const candidate = path.resolve(__dirname, '..', '..', '..', 'templates');
  return fs.existsSync(candidate) ? candidate : path.resolve(__dirname, '..', '..', 'templates');
}

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function serializeJson(value: unknown): string {
  return JSON.stringify(value, null, 2) + '\n';
}

/**
 * The command already registered for the nativ MCP server in `.mcp.json`, when it has the shape setup writes
 * (`<command> <args...> mcp`). Reusing it keeps hooks and permissions in step with what the project chose, so a
 * plain `nativ setup` or `nativ doctor --fix` never silently swaps a deliberate `--command` for auto-detection.
 */
export function configuredInvocation(root: string): CliInvocation | null {
  const text = readText(path.join(root, '.mcp.json'));
  if (text === null) return null;
  try {
    const parsed = parseJsonLoose(text);
    const server = isObject(parsed) && isObject(parsed.mcpServers) ? parsed.mcpServers[MCP_SERVER_NAME] : undefined;
    if (!isObject(server) || typeof server.command !== 'string' || !server.command.trim()) return null;
    const args = Array.isArray(server.args) ? server.args : [];
    if (args.length === 0 || args[args.length - 1] !== 'mcp' || !args.every((a) => typeof a === 'string')) return null;
    const prefixArgs = args.slice(0, -1) as string[];
    return { command: server.command, prefixArgs, portable: ![server.command, ...prefixArgs].some(isMachineBoundPath) };
  } catch {
    return null;
  }
}

/** Disk-derived paths plus files this run creates, in a fixed order so reruns match. */
function blockPaths(root: string, visibility: GitVisibility, changes: AssetChange[]): string[] {
  const disk = listGeneratedPaths(root, visibility);
  if (visibility === 'shared') return disk;
  const created = new Set(changes.filter((c) => c.action === 'created').map((c) => `/${c.path}`));
  const canonical = [
    '/.ai/', '/.nativ/', '/.worktrees/', '/AGENTS.md', '/CLAUDE.md', '/GEMINI.md', /* nativ-allow-state-literal */
    ...AGENT_FILES.map((f) => `/.claude/agents/${f}`), '/.mcp.json', '/.claude/settings.json', '/.codex/hooks.json',
    `/${CODEX_CONFIG_FILE}`, '/.agents/hooks.json',
  ];
  return canonical.filter((p) => disk.includes(p) || created.has(p));
}

/** External mode: provider files this run creates or finds on disk, in a fixed order. */
function externalPaths(root: string, changes: AssetChange[]): string[] {
  const disk = listGeneratedPaths(root, 'hidden');
  const projectFiles = changes.filter((c) => c.action === 'created' && c.path !== CONFIG_KEY);
  const made = projectFiles.map((c) => `/${c.path}`);
  const wanted = new Set([...disk, ...made]);
  wanted.delete('/.gitignore');
  return [...wanted].sort();
}

// Plan keys for the two external-mode writes that are not project files.
const EXCLUDE_KEY = '.git/info/exclude';
const CONFIG_KEY = 'state:config.json';

type Recorder = (rel: string, existing: string | null, next: string, detail?: string) => void;

/** The exclude file of the repo around root, or null in a folder without git. */
function gitExcludeFile(root: string): string | null {
  try {
    return excludeFilePath(root);
  } catch {
    return null;
  }
}

/** Outside legacy mode git is kept quiet through the local exclude file, never the project .gitignore. */
function planExclude(root: string, visibility: GitVisibility, changes: AssetChange[], record: Recorder): void {
  if (visibility === 'shared') return;
  const paths = externalPaths(root, changes);
  if (!paths.length) return;
  const file = gitExcludeFile(root);
  if (!file) return;
  const existing = readText(file);
  record(EXCLUDE_KEY, existing, applyBlock(existing, paths), 'nativ block');
}

/** True when .ai/ or .nativ/ is on disk or this run creates a file in one. */
function hasNativState(root: string, changes: AssetChange[]): boolean {
  const dirs: string[] = [LEGACY_DIRS.state, LEGACY_DIRS.settings];
  if (dirs.some((d) => fs.existsSync(path.join(root, d)))) return true;
  // The bare state config alone does not count: it is written for every setup
  const bareConfig = `${LEGACY_DIRS.settings}/${STATE_NAMES.config.rel}`;
  const made = changes.filter((c) => c.action === 'created' && c.path !== bareConfig);
  return made.some((c) => dirs.some((d) => c.path.startsWith(d + '/')));
}

/** Shown instead of writing Claude project files while the plugin, which delivers them, is missing. */
export const PLUGIN_INSTALL_STEP =
  'Claude Code: nativ writes no files into this project. Install the plugin once: ' +
  '/plugin marketplace add njeybe/nativ, then /plugin install nativ@nativ. ' +
  'It brings the hooks, MCP server, agents and directive.';

/** `projectFiles` is the opt-in to the old Claude project files (.mcp.json, hooks, agents, CLAUDE.md). */
export type PlanOptions = SetupOptions & { projectFiles?: boolean };

/** Computes what `nativ setup` would do, without touching disk. */
export function planSetup(rootArg: string, options: PlanOptions = {}): SetupPlan {
  const root = path.resolve(rootArg);
  const invocation = options.command?.trim()
    ? resolveCliInvocation({ command: options.command, hasBinary: options.hasBinary })
    : configuredInvocation(root) ?? resolveCliInvocation({ hasBinary: options.hasBinary });
  const desired = buildDesiredConfig(invocation);
  const templatesDir = options.templatesDir ?? getTemplatesDir();
  // Throws the settings error (naming the key) before anything is planned or written.
  const roleSettings = loadSettings(root);
  const changes: AssetChange[] = [];
  const warnings: string[] = [];
  const writes = new Map<string, string>();
  let visibility: GitVisibility = options.gitVisibility ?? 'hidden';

  if (!invocation.portable) {
    warnings.push(
      'nativ is not on PATH, so the generated config points at this machine\'s install. ' +
        'Install it globally (npm i -g @njeybe/nativ) or pass --command "npx -y @njeybe/nativ" so the config works for your team.',
    );
  }

  const record = (rel: string, existing: string | null, next: string, detail?: string) => {
    if (existing === null) {
      changes.push({ path: rel, action: 'created', detail });
      writes.set(rel, next);
    } else if (existing === next) {
      changes.push({ path: rel, action: 'unchanged' });
    } else {
      changes.push({ path: rel, action: 'updated', detail });
      writes.set(rel, next);
    }
  };

  const skip = (rel: string, detail: string) => {
    changes.push({ path: rel, action: 'skipped', detail });
    warnings.push(`${rel}: ${detail}`);
  };

  /** Reads a JSON file for merging. Returns null (after recording a skip) when it exists but is not valid JSON. */
  const readJsonObject = (
    rel: string,
    abs: string = path.join(root, rel),
  ): { text: string | null; value: Json } | null => {
    const text = readText(abs);
    if (text === null || !text.trim()) return { text, value: {} };
    try {
      const parsed = parseJsonLoose(text);
      if (isObject(parsed)) return { text, value: parsed };
    } catch {
      // Fall through.
    }
    skip(rel, 'exists but is not a valid JSON object; not modified. Fix or delete it and re-run.');
    return null;
  };

  // Design D7: no Claude project files unless asked; existing ones are left for `unsetup`.
  const claudeFiles = options.projectFiles === true;
  const otherClis = (options.clis ?? []).some((c) => c !== 'claude');
  const wantsDirective = claudeFiles || otherClis;
  const home = options.home ?? os.homedir();
  if (!claudeFiles && !pluginInstalled(home)) warnings.push(PLUGIN_INSTALL_STEP);

  // .mcp.json
  const mcp = claudeFiles ? readJsonObject('.mcp.json') : null;
  if (mcp) {
    const { merged, changed } = mergeMcpConfig(mcp.value, desired);
    record('.mcp.json', mcp.text, changed || mcp.text === null ? serializeJson(merged) : mcp.text, changed ? `${MCP_SERVER_NAME} server -> ${desired.cli} mcp` : undefined);
  }

  // .claude/settings.json
  const settings = claudeFiles ? readJsonObject('.claude/settings.json') : null;
  if (settings) {
    const { merged, changes: settingChanges, warnings: settingWarnings } = mergeClaudeSettings(settings.value, desired);
    warnings.push(...settingWarnings);
    record(
      '.claude/settings.json',
      settings.text,
      settingChanges.length || settings.text === null ? serializeJson(merged) : (settings.text ?? ''),
      settingChanges.join('; ') || undefined,
    );
  }

  // .gemini/settings.json: when options.clis names gemini (callers pass CLIs found), or the file exists
  const wantsGemini = options.clis?.includes('gemini') === true;
  const gemini = readJsonObject('.gemini/settings.json');
  if (gemini && (wantsGemini || gemini.text !== null)) {
    const { merged, changes: geminiChanges } = mergeGeminiSettings(gemini.value, desired);
    record(
      '.gemini/settings.json',
      gemini.text,
      geminiChanges.length || gemini.text === null ? serializeJson(merged) : (gemini.text ?? ''),
      geminiChanges.join('; ') || undefined,
    );
  }

  // .codex/hooks.json: same rule as Gemini; Codex needs the owner to trust changed hooks
  const wantsCodex = options.clis?.includes('codex') === true;
  const codex = readJsonObject('.codex/hooks.json');
  if (codex && (wantsCodex || codex.text !== null)) {
    const { merged, changes: codexChanges } = mergeCodexHooks(codex.value, desired);
    record(
      '.codex/hooks.json',
      codex.text,
      codexChanges.length || codex.text === null ? serializeJson(merged) : (codex.text ?? ''),
      codexChanges.join('; ') || undefined,
    );
    if (codexChanges.length) warnings.push(CODEX_TRUST_NOTE);
    // .codex/config.toml: nativ's MCP server, under the same rule; Codex loads it once the project is trusted
    const tomlText = readText(path.join(root, CODEX_CONFIG_FILE));
    const toml = mergeCodexMcp(tomlText, desired.mcpServer);
    const tomlDetail = toml.changed ? `${MCP_SERVER_NAME} server -> ${desired.cli} mcp` : undefined;
    if (toml.skipped) skip(CODEX_CONFIG_FILE, `${toml.skipped}; not modified.`);
    else record(CODEX_CONFIG_FILE, tomlText, toml.text, tomlDetail);
    if (toml.changed) warnings.push(CODEX_MCP_TRUST_NOTE);
  }

  // .agents/hooks.json: Antigravity, same rule as Gemini
  const wantsAg = options.clis?.includes('antigravity') === true;
  const ag = readJsonObject('.agents/hooks.json');
  if (ag && (wantsAg || ag.text !== null)) {
    const { merged, changes: agChanges } = mergeAntigravityHooks(ag.value, desired);
    record(
      '.agents/hooks.json',
      ag.text,
      agChanges.length || ag.text === null ? serializeJson(merged) : (ag.text ?? ''),
      agChanges.join('; ') || undefined,
    );
  }

  // .cursor/hooks.json: Cursor's agent, and agents that read Cursor's hook file; same rule as Gemini
  const wantsCursor = options.clis?.includes('cursor') === true;
  const cursor = readJsonObject(CURSOR_HOOKS_FILE);
  if (cursor && (wantsCursor || cursor.text !== null)) {
    const { merged, changes: cursorChanges } = mergeCursorHooks(cursor.value, desired);
    record(
      CURSOR_HOOKS_FILE,
      cursor.text,
      cursorChanges.length || cursor.text === null ? serializeJson(merged) : (cursor.text ?? ''),
      cursorChanges.join('; ') || undefined,
    );
  }

  // .opencode/plugins/nativ.js: written when OpenCode is named or found, kept current while it is nativ's own
  const opencodeText = readText(path.join(root, OPENCODE_PLUGIN_FILE));
  if (options.clis?.includes('opencode') || opencodeText !== null) {
    if (opencodeText === null || isNativOpencodePlugin(opencodeText)) {
      const next = renderOpencodePlugin(desired);
      record(OPENCODE_PLUGIN_FILE, opencodeText, next, opencodeText !== next ? 'nativ plugin' : undefined);
    } else {
      skip(OPENCODE_PLUGIN_FILE, 'exists and is not nativ\'s generated plugin; not overwritten.');
    }
  }

  const history = readManagedHistory(templatesDir);
  const shipped = (key: string): string[] => history[key] ?? [];

  // .claude/agents/*.md: new files only with project files; pristine stale copies always refresh
  for (const plan of planAgentFiles(root, templatesDir, roleSettings.roles)) {
    const { rel, file, next, existing, state } = plan;
    if (next === null) {
      if (claudeFiles) skip(rel, `template templates/claude-agents/${file} is missing from this nativ install.`);
      continue;
    }
    if (existing === null) {
      if (claudeFiles) record(rel, existing, next);
      continue;
    }
    if (existing === next) {
      if (claudeFiles) record(rel, existing, next);
      continue;
    }
    if (state === 'pristine' || (claudeFiles && options.force)) {
      record(rel, existing, next, state === 'pristine' ? 'template updated' : 'forced');
    } else if (claudeFiles) {
      skip(rel, state === 'modified' ? 'was edited by hand; not overwritten (use --force to replace).' : 'exists and is not managed by nativ; not overwritten (use --force to replace).');
    }
  }

  // AGENTS.md is the canonical directive; CLAUDE.md and GEMINI.md only ever get a pointer, and only when absent
  const agents = wantsDirective ? readText(path.join(templatesDir, 'AGENTS.md')) : '';
  if (!wantsDirective) {
    // The plugin delivers the directive; nothing to write.
  } else if (agents === null) {
    skip('AGENTS.md', 'template templates/AGENTS.md is missing from this nativ install.');
  } else {
    const next = stampManaged(agents);
    const existing = readText(path.join(root, 'AGENTS.md'));
    if (existing === null || existing === next) record('AGENTS.md', existing, next);
    else if (managedState(existing, shipped('AGENTS.md')) === 'pristine' || options.force) record('AGENTS.md', existing, next, 'template updated');
    else skip('AGENTS.md', 'exists and was not written by nativ (or was edited); not overwritten (use --force to replace).');
  }
  const pointers: [string, string][] = [];
  if (claudeFiles) pointers.push(['CLAUDE.md', 'Claude Code']);
  // GEMINI.md points at AGENTS.md, so it needs that file written or present
  const hasAgents = changes.some((c) => c.path === 'AGENTS.md' && c.action !== 'skipped')
    || readText(path.join(root, 'AGENTS.md')) !== null;
  if (wantsDirective && hasAgents) pointers.push(['GEMINI.md', 'Gemini / Antigravity']);
  for (const [file, title] of pointers) {
    const existing = readText(path.join(root, file));
    if (existing === null) record(file, null, stampManaged(`# ${title} directive\n\n@AGENTS.md\n`));
    else changes.push({ path: file, action: 'unchanged', detail: /AGENTS\.md/.test(existing) ? undefined : 'exists; does not reference AGENTS.md' });
  }

  // .nativ/config.json
  // Only a folder with .ai/ keeps its setup in the tree; every other folder acts like external mode.
  const external = resolveState(root).mode !== 'legacy';
  const configKey = external ? CONFIG_KEY : '.nativ/config.json'; /* nativ-allow-state-literal */
  const config = external
    ? readJsonObject(configKey, settingsWrite.projectConfigPath(root))
    : readJsonObject(configKey);
  if (config) {
    const next: Json = { ...config.value };
    let detail: string | undefined;
    if (options.enforcement && next.enforcement !== options.enforcement) {
      next.enforcement = options.enforcement;
      detail = `enforcement=${options.enforcement}`;
    } else if (next.enforcement === undefined) {
      next.enforcement = loadEnforcementMode(root);
      detail = `enforcement=${String(next.enforcement)}`;
    }
    if (options.gitVisibility && next.gitVisibility !== options.gitVisibility) {
      next.gitVisibility = options.gitVisibility;
      detail = [detail, `gitVisibility=${options.gitVisibility}`].filter(Boolean).join(', ');
    }
    record(configKey, config.text, detail || config.text === null ? serializeJson(next) : (config.text ?? ''), detail);
    visibility = options.gitVisibility ?? (next.gitVisibility === 'shared' ? 'shared' : 'hidden');
  }

  // .gitignore: the managed block, from what is on disk plus what this run creates
  if (external) {
    planExclude(root, visibility, changes, record);
    return { root, invocation, changes, warnings, writes };
  }
  const paths = blockPaths(root, visibility, changes);
  const ignore = readText(path.join(root, '.gitignore'));
  // A Claude-only setup with no nativ state has nothing to ignore
  if (wantsDirective || hasNativState(root, changes)) {
    record('.gitignore', ignore, applyBlock(ignore, paths), 'nativ block');
  }
  const gitRmCommand = trackedNativPaths(root, paths).command;
  if (gitRmCommand) warnings.push(`nativ files are already tracked by git. To stop tracking them, run: ${gitRmCommand}`);

  return { root, invocation, changes, warnings, writes, gitRmCommand: gitRmCommand || undefined };
}

/** Writes the planned config through its owner, with the same content. */
function writeConfig(root: string, content: string): void {
  const planned = JSON.parse(content) as Record<string, unknown>;
  settingsWrite.mutateProjectConfig(root, (config) => {
    for (const key of Object.keys(config)) delete config[key];
    Object.assign(config, planned);
  });
}

function writeExcludeText(root: string, content: string): void {
  const file = excludeFilePath(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

/** Writes the planned differences. Idempotent: applying twice changes nothing the second time. */
export function applySetup(
  rootArg: string,
  options: PlanOptions & { dryRun?: boolean } = {},
): SetupResult {
  const plan = planSetup(rootArg, options);
  if (!options.dryRun) {
    for (const [rel, content] of plan.writes) {
      if (rel === '.nativ/config.json' || rel === CONFIG_KEY) { /* nativ-allow-state-literal */
        writeConfig(plan.root, content);
        continue;
      }
      if (rel === EXCLUDE_KEY) {
        writeExcludeText(plan.root, content);
        continue;
      }
      const file = path.join(plan.root, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, content, 'utf8');
      fs.renameSync(tmp, file);
    }
  }
  return {
    root: plan.root,
    dryRun: options.dryRun === true,
    invocation: plan.invocation,
    changes: plan.changes,
    warnings: plan.warnings,
    gitRmCommand: plan.gitRmCommand,
  };
}

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { HOOK_KIND_PATTERN, buildDesiredConfig, isObject, nativHookGroups, WantedHook } from './config-merger.js';
import type { DesiredClaudeConfig, Json } from './config-merger.js';
import { codexHookGroups } from './codex-hooks.js';
import { CODEX_CONFIG_FILE, mergeCodexMcp } from './codex-mcp.js';
import { CURSOR_HOOKS_FILE, onlyNativCursor } from './cursor-hooks.js';
import { OPENCODE_PLUGIN_FILE, isNativOpencodePlugin } from './opencode-plugin.js';
import { ANTIGRAVITY_HOOK_KEY, onlyNativAntigravity } from './antigravity-hooks.js';
import { LEGACY_DIRS, legacyRelPath, resolveState } from '../../modules/state/index.js';
import { AGENT_FILES, MCP_SERVER_NAME, managedState } from './types.js';

export const BLOCK_START = '# >>> nativ (managed) >>>';
export const BLOCK_END = '# <<< nativ (managed) <<<';

export type GitVisibility = 'hidden' | 'shared';

/** Secret and machine-local paths: ignored even when the team shares nativ's files. */
export const SHARED_PATHS = [
  `/${legacyRelPath('localSettings')}`,
  `/${legacyRelPath('logsDir')}/`,
  `/${LEGACY_DIRS.settings}/*.log`,
  `/${legacyRelPath('notifyState')}`,
  `/${legacyRelPath('runsDir')}/`,
  `/${legacyRelPath('eventsDir')}/`,
  `/${legacyRelPath('scorecard')}`,
  `/${LEGACY_DIRS.worktrees}/`,
] as const;

const read = (root: string, rel: string): string | null => {
  try {
    return fs.readFileSync(path.join(root, rel), 'utf8');
  } catch {
    return null;
  }
};

/** Exactly what older nativ versions wrote for CLAUDE.md / GEMINI.md. */
function isOldPointer(text: string): boolean {
  const lf = text.replace(/\r\n/g, '\n');
  return ['Claude Code', 'Gemini / Antigravity'].some((t) => lf === `# ${t} directive\n\n@AGENTS.md\n`);
}

function isNativOwnedFile(text: string | null, allowPointer: boolean): boolean {
  if (text === null) return false;
  if (managedState(text) !== 'unmanaged') return true;
  return allowPointer && isOldPointer(text);
}

const parseObject = (text: string | null): Json | null => {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
};

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** nativ's own server entry, for whatever command setup was configured to use. */
function ownedServer(entry: unknown): boolean {
  if (!isObject(entry) || typeof entry.command !== 'string') return false;
  if (Object.keys(entry).some((k) => k !== 'command' && k !== 'args')) return false;
  const args = entry.args;
  if (!Array.isArray(args) || args.length === 0 || !args.every((a) => typeof a === 'string')) return false;
  const invocation = { command: entry.command, prefixArgs: args.slice(0, -1) as string[], portable: true };
  const want = buildDesiredConfig(invocation).mcpServer;
  return sameJson(entry, { command: want.command, args: want.args });
}

function onlyNativMcp(root: string): boolean {
  const json = parseObject(read(root, '.mcp.json'));
  if (!json) return false;
  const keys = Object.keys(json).filter((k) => k !== 'mcpServers');
  if (keys.length || !isObject(json.mcpServers)) return false;
  const servers = json.mcpServers;
  const names = Object.keys(servers);
  return names.length > 0 && names.every((n) => n === MCP_SERVER_NAME && ownedServer(servers[n]));
}

/** CLI strings that setup wrote into hook commands; `nativ` is always a candidate. */
function clisFromHooks(hooks: unknown): string[] {
  const found = new Set<string>(['nativ']);
  if (!isObject(hooks)) return [...found];
  for (const groups of Object.values(hooks)) {
    for (const g of Array.isArray(groups) ? groups : []) {
      for (const h of isObject(g) && Array.isArray(g.hooks) ? g.hooks : []) {
        const m = isObject(h) ? /^(.+) hook (check|context|event)( --cli claude)?$/.exec(String(h.command)) : null;
        if (m) found.add(m[1]);
      }
    }
  }
  return [...found];
}

/** The generated config for an already-rendered CLI string (it may hold spaces or quotes). */
function desiredFor(cli: string): DesiredClaudeConfig {
  const mark = 'CLIMARK';
  const text = JSON.stringify(buildDesiredConfig({ command: mark, prefixArgs: [], portable: true }));
  return JSON.parse(text.split(mark).join(JSON.stringify(cli).slice(1, -1))) as DesiredClaudeConfig;
}

// Every matcher an earlier nativ release wrote, per event.
const W = 'Write|Edit|MultiEdit|NotebookEdit';
const OLD_MATCHERS: Record<string, string[]> = {
  PreToolUse: [
    W, `${W}|Agent|Task`, `${W}|Bash|Agent|Task`,
    `${W}|Bash|PowerShell|Agent|Task|WebSearch|WebFetch|Read|Grep|Glob|mcp__nativ__.*`,
  ],
  PostToolUse: [
    `${W}|Bash|Agent|Task|mcp__nativ__.*`, `${W}|Bash|PowerShell|Agent|Task|WebSearch|WebFetch|mcp__nativ__.*`,
  ],
};

function ownedHooks(hooks: unknown, wants: DesiredClaudeConfig[]): boolean {
  if (!isObject(hooks)) return false;
  const groupOk = (event: string, g: unknown): boolean => wants.some((want) => {
    return (nativHookGroups(want)[event] ?? []).some((w) => wantedOwns(event, w, g));
  });
  return Object.entries(hooks).every(([event, groups]) =>
    Array.isArray(groups) && groups.every((g) => groupOk(event, g)));
}

function wantedOwns(event: string, w: WantedHook, g: unknown): boolean {
  const hook = { type: 'command', command: w.command, timeout: w.timeout };
  // Activity hooks count as nativ's with or without the async flag.
  const hooks = w.kind === 'event' ? [hook, { ...hook, async: true }] : [hook];
  const matchers = [w.matcher, ...(OLD_MATCHERS[event] ?? [])];
  return matchers.some((matcher) => hooks.some((h) => sameJson(g, { matcher, hooks: [h] })));
}

// Setup unions entries, so a file may hold those of an older invocation too.
function ownedPermissions(perms: unknown, wants: DesiredClaudeConfig[]): boolean {
  if (!isObject(perms)) return false;
  const keys = ['allow', 'deny', 'ask'] as const;
  return Object.entries(perms).every(([k, v]) => {
    const key = keys.find((x) => x === k);
    return key !== undefined && Array.isArray(v) &&
      v.every((e) => typeof e === 'string' && wants.some((w) => w[key].includes(e)));
  });
}

function onlyNativSettings(root: string): boolean {
  const json = parseObject(read(root, '.claude/settings.json'));
  if (!json) return false;
  const allowed = new Set(['permissions', 'hooks', 'enabledMcpjsonServers']);
  if (Object.keys(json).some((k) => !allowed.has(k))) return false;
  const wants = clisFromHooks(json.hooks).map(desiredFor);
  if (json.permissions !== undefined && !ownedPermissions(json.permissions, wants)) return false;
  if (json.hooks !== undefined && !ownedHooks(json.hooks, wants)) return false;
  const enabled = json.enabledMcpjsonServers;
  return enabled === undefined || (Array.isArray(enabled) && enabled.every((s) => s === MCP_SERVER_NAME));
}

/** CLI strings found in nativ's Codex hook commands; `nativ` is always a candidate. */
function codexClis(hooks: unknown): string[] {
  const found = new Set<string>(['nativ']);
  const re = new RegExp(`^(.+) hook (${HOOK_KIND_PATTERN}) --cli codex$`);
  for (const groups of Object.values(isObject(hooks) ? hooks : {})) {
    for (const g of Array.isArray(groups) ? groups : []) {
      for (const h of isObject(g) && Array.isArray(g.hooks) ? g.hooks : []) {
        const m = isObject(h) ? re.exec(String(h.command)) : null;
        if (m) found.add(m[1]);
      }
    }
  }
  return [...found];
}

/** True when .codex/hooks.json holds only nativ's own hook entries. */
function onlyNativCodexHooks(root: string): boolean {
  const json = parseObject(read(root, '.codex/hooks.json'));
  if (!json || Object.keys(json).some((k) => k !== 'hooks') || !isObject(json.hooks)) return false;
  const wants = codexClis(json.hooks).map(desiredFor);
  const owned = (event: string, g: unknown): boolean => wants.some((want) =>
    (codexHookGroups(want)[event] ?? []).some((w) => wantedOwns(event, w, g)));
  return Object.entries(json.hooks).every(([event, groups]) =>
    Array.isArray(groups) && groups.every((g) => owned(event, g)));
}

// Setup's layout of nativ's table; its values are JSON, which TOML reads the same way.
const CODEX_TABLE = /^\[.*\]\ncommand = (".*")\nargs = (\[.*\])\n$/;

/** True when .codex/config.toml holds nothing but the [mcp_servers.nativ] table setup writes. */
function onlyNativCodexMcp(root: string): boolean {
  const text = read(root, CODEX_CONFIG_FILE)?.replace(/\r\n/g, '\n') ?? '';
  const values = CODEX_TABLE.exec(text);
  const entry = values ? parseObject(`{"command":${values[1]},"args":${values[2]}}`) : null;
  if (!entry || !ownedServer(entry)) return false;
  const server = { command: String(entry.command), args: entry.args as string[] };
  return mergeCodexMcp(null, server).text === text;
}

/** True when .agents/hooks.json holds only nativ's own hook entry. */
function onlyNativAgentsHooks(root: string): boolean {
  const json = parseObject(read(root, '.agents/hooks.json'));
  const entry = json?.[ANTIGRAVITY_HOOK_KEY];
  const re = /^(.+) hook context --cli antigravity$/;
  const start = isObject(entry) && Array.isArray(entry.SessionStart) ? entry.SessionStart[0] : null;
  const m = isObject(start) ? re.exec(String(start.command)) : null;
  return m !== null && onlyNativAntigravity(json, desiredFor(m[1]));
}

/** True when .cursor/hooks.json holds only nativ's own entries; its commands carry this machine's paths. */
function onlyNativCursorHooks(root: string): boolean {
  const json = parseObject(read(root, CURSOR_HOOKS_FILE));
  const hooks = isObject(json?.hooks) ? json.hooks : null;
  const start = hooks && Array.isArray(hooks.sessionStart) ? hooks.sessionStart[0] : null;
  const m = isObject(start) ? /^(.+) hook context --cli cursor$/.exec(String(start.command)) : null;
  return m !== null && onlyNativCursor(json, desiredFor(m[1]));
}

/** Root-anchored paths nativ generated in this project, per the git-visibility choice. */
export function listGeneratedPaths(root: string, visibility: GitVisibility = 'hidden'): string[] {
  if (visibility === 'shared') return [...SHARED_PATHS];
  // External mode keeps state outside the project, so there are no state folders to ignore
  const external = resolveState(root).mode === 'external';
  const dirs = external ? [] : [LEGACY_DIRS.state, LEGACY_DIRS.settings, LEGACY_DIRS.worktrees];
  const paths = dirs.map((d) => `/${d}/`);
  for (const file of ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md']) {
    if (isNativOwnedFile(read(root, file), true)) paths.push(`/${file}`);
  }
  for (const file of AGENT_FILES) {
    const rel = `.claude/agents/${file}`;
    if (isNativOwnedFile(read(root, rel), false)) paths.push(`/${rel}`);
  }
  if (onlyNativMcp(root)) paths.push('/.mcp.json');
  if (onlyNativSettings(root)) paths.push('/.claude/settings.json');
  if (onlyNativCodexHooks(root)) paths.push('/.codex/hooks.json');
  if (onlyNativCodexMcp(root)) paths.push(`/${CODEX_CONFIG_FILE}`);
  if (onlyNativAgentsHooks(root)) paths.push('/.agents/hooks.json');
  if (onlyNativCursorHooks(root)) paths.push(`/${CURSOR_HOOKS_FILE}`);
  if (isNativOpencodePlugin(read(root, OPENCODE_PLUGIN_FILE))) paths.push(`/${OPENCODE_PLUGIN_FILE}`);
  return paths;
}

export function renderBlock(paths: string[], eol = '\n'): string {
  return [BLOCK_START, ...paths, BLOCK_END].join(eol);
}

/** Inserts or replaces the managed block; text outside it and its line endings stay as they were. */
export function applyBlock(existing: string | null, paths: string[]): string {
  const text = existing ?? '';
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const block = renderBlock(paths, eol);
  const start = text.indexOf(BLOCK_START);
  const endAt = start === -1 ? -1 : text.indexOf(BLOCK_END, start);
  if (start !== -1 && endAt !== -1) {
    return text.slice(0, start) + block + text.slice(endAt + BLOCK_END.length);
  }
  if (text.trim() === '') return block + eol;
  const sep = text.endsWith('\n') ? eol : eol + eol;
  return text + sep + block + eol;
}

export interface TrackedResult {
  tracked: string[];
  /** Command for the human to run; nativ never runs it. */
  command: string;
}

/** Lists generated paths that git already tracks. Non-git folders give an empty list. */
export function trackedNativPaths(root: string, paths: string[]): TrackedResult {
  const none = { tracked: [], command: '' };
  const specs = paths.map((p) => p.replace(/^\//, '')).filter((p) => !p.includes('*'));
  if (!specs.length) return none;
  const out = spawnSync('git', ['ls-files', '-z', '--', ...specs], { cwd: root, encoding: 'utf8' });
  if (out.status !== 0 || !out.stdout) return none;
  const files = out.stdout.split('\0').filter(Boolean);
  const tracked = specs.filter((s) => files.some((f) => f === s || f.startsWith(s.endsWith('/') ? s : `${s}/`)));
  if (!tracked.length) return none;
  return { tracked, command: `git rm --cached -r -- ${tracked.join(' ')}` };
}

/** Removes only the managed block, found by its markers; every other line stays as it was. */
export function removeBlock(existing: string): string {
  const start = existing.indexOf(BLOCK_START);
  const endAt = start === -1 ? -1 : existing.indexOf(BLOCK_END, start);
  if (endAt === -1) return existing;
  const eol = existing.includes('\r\n') ? '\r\n' : '\n';
  let before = existing.slice(0, start);
  let after = existing.slice(endAt + BLOCK_END.length);
  if (after.startsWith(eol)) after = after.slice(eol.length);
  // Setup left one blank line before the block; take it away with the block.
  if (before.endsWith(eol + eol)) before = before.slice(0, -eol.length);
  return before + after;
}

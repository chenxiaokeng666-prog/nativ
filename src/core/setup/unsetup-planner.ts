import fs from 'node:fs';
import path from 'node:path';
import { CODEX_CONFIG_FILE, removeCodexMcp } from './codex-mcp.js';
import { ANTIGRAVITY_HOOK_KEY } from './antigravity-hooks.js';
import { CURSOR_HOOKS_FILE } from './cursor-hooks.js';
import { OPENCODE_PLUGIN_FILE, isNativOpencodePlugin } from './opencode-plugin.js';
import { HOOK_KIND_PATTERN, buildDesiredConfig, isObject } from './config-merger.js';
import type { Json } from './config-merger.js';
import { getTemplatesDir } from './setup-planner.js';
import { AGENT_FILES, MCP_SERVER_NAME, managedState } from './types.js';

/** One change to a project file: delete it, or replace it with `content` (user parts kept). */
export interface UnsetupAction {
  path: string;
  kind: 'delete' | 'rewrite';
  detail: string;
  content?: string;
}

export interface UnsetupPlan {
  root: string;
  actions: UnsetupAction[];
  /** Files nativ wrote once but a person edited since; they stay as they are. */
  kept: string[];
}

const read = (root: string, rel: string): string | null => {
  try {
    return fs.readFileSync(path.join(root, rel), 'utf8');
  } catch {
    return null;
  }
};

function readHistory(templatesDir: string): Record<string, string[]> {
  const text = read(templatesDir, 'managed-history.json');
  return text === null ? {} : (JSON.parse(text) as Record<string, string[]>);
}

function parseObject(text: string | null): Json | null {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

const serialize = (value: Json): string => `${JSON.stringify(value, null, 2)}\n`;

function planTemplateFile(root: string, rel: string, shipped: string[], plan: UnsetupPlan): void {
  const text = read(root, rel);
  if (text === null) return;
  if (managedState(text, shipped) === 'pristine') {
    plan.actions.push({ path: rel, kind: 'delete', detail: 'written by nativ, never edited' });
  } else {
    plan.kept.push(rel);
  }
}

function planMcp(root: string, plan: UnsetupPlan): void {
  const json = parseObject(read(root, '.mcp.json'));
  if (!json || !isObject(json.mcpServers) || !(MCP_SERVER_NAME in json.mcpServers)) return;
  const { [MCP_SERVER_NAME]: _nativ, ...servers } = json.mcpServers;
  const { mcpServers: _all, ...rest } = json;
  const detail = `remove the ${MCP_SERVER_NAME} server entry`;
  if (Object.keys(servers).length === 0 && Object.keys(rest).length === 0) {
    plan.actions.push({ path: '.mcp.json', kind: 'delete', detail: `${detail}; nothing else is left` });
    return;
  }
  const next = Object.keys(servers).length ? { ...json, mcpServers: servers } : rest;
  plan.actions.push({ path: '.mcp.json', kind: 'rewrite', detail, content: serialize(next) });
}

function planCodexMcp(root: string, plan: UnsetupPlan): void {
  const text = read(root, CODEX_CONFIG_FILE);
  if (text === null) return;
  const edit = removeCodexMcp(text);
  if (!edit.changed) return;
  const detail = `remove the [mcp_servers.${MCP_SERVER_NAME}] table`;
  if (edit.text.trim() === '') {
    plan.actions.push({ path: CODEX_CONFIG_FILE, kind: 'delete', detail: `${detail}; nothing else is left` });
    return;
  }
  plan.actions.push({ path: CODEX_CONFIG_FILE, kind: 'rewrite', detail, content: edit.text });
}

const isNativHook = (h: unknown): boolean => isObject(h) && typeof h.command === 'string'
  && new RegExp(`\\bhook (${HOOK_KIND_PATTERN})\\b`).test(h.command) && /nativ|cli\.js/.test(h.command);

/** The `<cli>` part of each nativ hook command; `nativ` is always a candidate. */
function hookClis(hooks: unknown): string[] {
  const found = new Set<string>(['nativ']);
  for (const groups of Object.values(isObject(hooks) ? hooks : {})) {
    for (const g of Array.isArray(groups) ? groups : []) {
      for (const h of isObject(g) && Array.isArray(g.hooks) ? g.hooks : []) {
        const m = isNativHook(h) ? new RegExp(`^(.+) hook (${HOOK_KIND_PATTERN})`).exec(String(h.command)) : null;
        if (m) found.add(m[1]);
      }
    }
  }
  return [...found];
}

function stripHooks(hooks: Json): Json {
  const out: Json = {};
  for (const [event, groups] of Object.entries(hooks)) {
    if (!Array.isArray(groups)) {
      out[event] = groups;
      continue;
    }
    const kept = groups.flatMap((g) => {
      if (!isObject(g) || !Array.isArray(g.hooks)) return [g];
      const own = g.hooks.filter((h) => !isNativHook(h));
      if (own.length === g.hooks.length) return [g];
      return own.length ? [{ ...g, hooks: own }] : [];
    });
    if (kept.length) out[event] = kept;
  }
  return out;
}

function stripPermissions(perms: Json, clis: string[]): Json {
  const nativ = new Set<string>();
  for (const cli of clis) {
    const want = buildDesiredConfig({ command: cli, prefixArgs: [], portable: true });
    [...want.allow, ...want.deny, ...want.ask].forEach((r) => nativ.add(r));
  }
  const out: Json = {};
  for (const [key, value] of Object.entries(perms)) {
    const rest = Array.isArray(value) ? value.filter((r) => !nativ.has(String(r))) : value;
    if (!Array.isArray(rest) || rest.length) out[key] = rest;
  }
  return out;
}

/** Rewrites or deletes a hook file once nativ's entries are out; `rest` is what is left. */
function pushHookEdit(plan: UnsetupPlan, rel: string, next: Json, rest: Json): void {
  const detail = 'remove nativ hooks';
  if (Object.keys(rest).length === 0) {
    plan.actions.push({ path: rel, kind: 'delete', detail: `${detail}; nothing else is left` });
    return;
  }
  plan.actions.push({ path: rel, kind: 'rewrite', detail, content: serialize(next) });
}

/** Drops the `hooks` key when empty and reports what else the file holds. */
function planGroupedHooks(root: string, rel: string, plan: UnsetupPlan): void {
  const json = parseObject(read(root, rel));
  if (!json || !isObject(json.hooks)) return;
  const hooks = stripHooks(json.hooks);
  if (JSON.stringify(hooks) === JSON.stringify(json.hooks)) return;
  const { hooks: _old, ...rest } = json;
  const next = Object.keys(hooks).length ? { ...json, hooks } : rest;
  pushHookEdit(plan, rel, next, next);
}

function planCursorHooks(root: string, plan: UnsetupPlan): void {
  const json = parseObject(read(root, CURSOR_HOOKS_FILE));
  if (!json || !isObject(json.hooks)) return;
  const hooks: Json = {};
  for (const [event, list] of Object.entries(json.hooks)) {
    const kept = Array.isArray(list) ? list.filter((e) => !isNativHook(e)) : list;
    if (!Array.isArray(kept) || kept.length) hooks[event] = kept;
  }
  if (JSON.stringify(hooks) === JSON.stringify(json.hooks)) return;
  const { hooks: _old, ...rest } = json;
  const next = Object.keys(hooks).length ? { ...json, hooks } : rest;
  const { version: _version, ...others } = next;
  pushHookEdit(plan, CURSOR_HOOKS_FILE, next, others);
}

function planAntigravityHooks(root: string, plan: UnsetupPlan): void {
  const rel = '.agents/hooks.json';
  const json = parseObject(read(root, rel));
  const entry = json?.[ANTIGRAVITY_HOOK_KEY];
  const start = isObject(entry) && Array.isArray(entry.SessionStart) ? entry.SessionStart[0] : null;
  if (!json || !isNativHook(start)) return;
  const { [ANTIGRAVITY_HOOK_KEY]: _nativ, ...rest } = json;
  pushHookEdit(plan, rel, rest, rest);
}

function planOpencodePlugin(root: string, plan: UnsetupPlan): void {
  if (!isNativOpencodePlugin(read(root, OPENCODE_PLUGIN_FILE))) return;
  plan.actions.push({ path: OPENCODE_PLUGIN_FILE, kind: 'delete', detail: 'plugin generated by nativ' });
}

function planSettings(root: string, plan: UnsetupPlan): void {
  const json = parseObject(read(root, '.claude/settings.json'));
  if (!json) return;
  const next: Json = { ...json };
  if (isObject(json.hooks)) next.hooks = stripHooks(json.hooks);
  if (isObject(json.permissions)) next.permissions = stripPermissions(json.permissions, hookClis(json.hooks));
  if (Array.isArray(json.enabledMcpjsonServers)) {
    next.enabledMcpjsonServers = json.enabledMcpjsonServers.filter((s) => s !== MCP_SERVER_NAME);
  }
  for (const key of ['hooks', 'permissions', 'enabledMcpjsonServers']) {
    const v = next[key];
    if (v !== undefined && (Array.isArray(v) ? v.length === 0 : isObject(v) && !Object.keys(v).length)) {
      delete next[key];
    }
  }
  if (JSON.stringify(next) === JSON.stringify(json)) return;
  const detail = 'remove nativ hooks and permission rules';
  if (Object.keys(next).length === 0) {
    plan.actions.push({ path: '.claude/settings.json', kind: 'delete', detail: `${detail}; nothing else is left` });
    return;
  }
  plan.actions.push({ path: '.claude/settings.json', kind: 'rewrite', detail, content: serialize(next) });
}

/** What `nativ unsetup` would remove from the project: only content nativ wrote and nobody edited. */
export function planUnsetup(rootArg: string, templatesDir: string = getTemplatesDir()): UnsetupPlan {
  const root = path.resolve(rootArg);
  const history = readHistory(templatesDir);
  const plan: UnsetupPlan = { root, actions: [], kept: [] };
  planMcp(root, plan);
  planCodexMcp(root, plan);
  planSettings(root, plan);
  planGroupedHooks(root, '.codex/hooks.json', plan);
  planGroupedHooks(root, '.gemini/settings.json', plan);
  planCursorHooks(root, plan);
  planAntigravityHooks(root, plan);
  planOpencodePlugin(root, plan);
  for (const file of AGENT_FILES) {
    planTemplateFile(root, `.claude/agents/${file}`, history[`claude-agents/${file}`] ?? [], plan);
  }
  for (const file of ['CLAUDE.md', 'AGENTS.md']) planTemplateFile(root, file, history[file] ?? [], plan);
  return plan;
}

/** Writes the plan. Deleted files only; every path is inside the project root. */
export function applyUnsetup(plan: UnsetupPlan): void {
  for (const action of plan.actions) {
    const file = path.join(plan.root, action.path);
    if (action.kind === 'delete') fs.rmSync(file);
    else fs.writeFileSync(file, action.content ?? '');
  }
}

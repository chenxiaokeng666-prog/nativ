import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EXAMPLE_ENV_FILES, parseEnvContent } from '../db/env-parser.js';
import { defaultSpawn, findOnPath } from './spawn.js';
import type { CurrentProviderId, ProviderDeps } from './types.js';

export { findOnPath };

export type AccessState =
  | 'connected'
  | 'signed-out'
  | 'expired'
  | 'not-installed'
  | 'unreachable';
export type AccessVia = 'subscription' | 'api-key' | null;

export interface AccessResult {
  id: CurrentProviderId;
  state: AccessState;
  via: AccessVia;
  expiresAt: string | null;
  checkedAt: string;
  /** Names only, never values. */
  variables?: string[];
  /** Per variable: 'process environment' or the .env file name. Never values. */
  sources?: Record<string, string>;
}

export interface AccessDeps extends ProviderDeps {
  /** Skips the cache read; the result is still cached. */
  fresh?: boolean;
  /** Stat only; the file is never opened. */
  exists?: (file: string) => boolean;
  /** Variable name -> .env file name it is set in; values are dropped inside. */
  envFileSources?: (root: string) => Record<string, string>;
  home?: string;
}

interface Probe {
  state: AccessState;
  via: AccessVia;
  expiresAt: string | null;
  variables?: string[];
  sources?: Record<string, string>;
}

const TTL_MS = 60_000;
const API_VARS: Partial<Record<CurrentProviderId, string[]>> = {
  'claude-api': ['ANTHROPIC_API_KEY'],
  'openai-api': ['OPENAI_API_KEY'],
  'gemini-api': ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
};
const CLI_BINARY: Partial<Record<CurrentProviderId, string>> = {
  'claude-cli': 'claude',
  'codex-cli': 'codex',
  'gemini-cli': 'gemini',
  'antigravity-cli': 'agy',
};
const NOT_INSTALLED: Probe = { state: 'not-installed', via: null, expiresAt: null };
const UNREACHABLE: Probe = { state: 'unreachable', via: null, expiresAt: null };

function listEnvFiles(root: string): string[] {
  try {
    return fs
      .readdirSync(root)
      .filter((f) => /^\.env(\.|$)/.test(f) && !EXAMPLE_ENV_FILES.includes(f))
      .sort();
  } catch {
    // No readable project folder means no .env files to report.
    return [];
  }
}

/** Maps each non-empty variable to the .env file it was read from; values are dropped. */
function defaultEnvFileSources(root: string): Record<string, string> {
  const sources: Record<string, string> = {};
  for (const file of listEnvFiles(root)) {
    const values = parseEnvContent(fs.readFileSync(path.join(root, file), 'utf8'));
    for (const [name, value] of Object.entries(values)) {
      if (value.trim().length > 0) sources[name] = file;
    }
  }
  return sources;
}

function checkApiKey(root: string, id: CurrentProviderId, deps: AccessDeps): Probe {
  const env = deps.env ?? process.env;
  const fromFiles = (deps.envFileSources ?? defaultEnvFileSources)(root);
  const sources: Record<string, string> = {};
  for (const name of API_VARS[id] ?? []) {
    if (String(env[name] ?? '').trim().length > 0) sources[name] = 'process environment';
    else if (fromFiles[name]) sources[name] = fromFiles[name];
  }
  const found = Object.keys(sources);
  if (found.length === 0) return { state: 'signed-out', via: null, expiresAt: null };
  return { state: 'connected', via: 'api-key', expiresAt: null, variables: found, sources };
}

async function runStatus(
  root: string,
  command: string,
  args: string[],
  deps: AccessDeps,
  timeoutMs = 10_000,
) {
  const request = { cwd: root, env: deps.env ?? process.env, input: '', timeoutMs };
  return (deps.spawn ?? defaultSpawn)(command, args, request);
}

async function checkClaude(root: string, deps: AccessDeps, now: number): Promise<Probe> {
  const run = await runStatus(root, 'claude', ['auth', 'status'], deps);
  if (run.notFound) return NOT_INSTALLED;
  let expiresAt: string | null = null;
  let loggedIn = run.code === 0;
  try {
    const data = JSON.parse(run.stdout);
    if (typeof data.loggedIn === 'boolean') loggedIn = data.loggedIn;
    if (data.loginExpiresAt) expiresAt = new Date(data.loginExpiresAt).toISOString();
  } catch {
    // Not JSON: the exit code alone decides.
  }
  if (!loggedIn) return { state: 'signed-out', via: null, expiresAt };
  const expired = expiresAt !== null && Date.parse(expiresAt) <= now;
  return { state: expired ? 'expired' : 'connected', via: 'subscription', expiresAt };
}

async function checkCodex(root: string, deps: AccessDeps): Promise<Probe> {
  const run = await runStatus(root, 'codex', ['login', 'status'], deps);
  if (run.notFound) return NOT_INSTALLED;
  if (run.code !== 0) return { state: 'signed-out', via: null, expiresAt: null };
  return { state: 'connected', via: 'subscription', expiresAt: null };
}

// agy has no status command: a model list means signed in. The keyring is never read.
async function checkAntigravity(root: string, deps: AccessDeps): Promise<Probe> {
  // Real runs take 2-4 s; a timeout or spawn failure says nothing about sign-in.
  const run = await runStatus(root, 'agy', ['models'], deps, 20_000);
  if (run.notFound) return NOT_INSTALLED;
  if (run.timedOut || run.code === null) return UNREACHABLE;
  const lines = run.stdout.split(/\r?\n/);
  const start = lines.findIndex((l) => /fetching available models/i.test(l));
  const models = lines.slice(start + 1).filter((l) => /^\S+\t\S/.test(l));
  if (run.code === 0 && models.length > 0) {
    return { state: 'connected', via: 'subscription', expiresAt: null };
  }
  return { state: 'signed-out', via: null, expiresAt: null };
}

function checkGemini(deps: AccessDeps): Probe {
  const home = deps.home ?? os.homedir();
  const exists = deps.exists ?? fs.existsSync;
  if (!exists(path.join(home, '.gemini', 'oauth_creds.json'))) {
    return { state: 'signed-out', via: null, expiresAt: null };
  }
  return { state: 'connected', via: 'subscription', expiresAt: null };
}

async function probe(root: string, id: CurrentProviderId, deps: AccessDeps, now: number) {
  const binary = CLI_BINARY[id];
  if (!binary) return checkApiKey(root, id, deps);
  const hasBinary = deps.hasBinary ?? ((b: string) => findOnPath(b, deps.env ?? process.env) !== null);
  if (!hasBinary(binary)) return NOT_INSTALLED;
  if (id === 'claude-cli') return checkClaude(root, deps, now);
  if (id === 'codex-cli') return checkCodex(root, deps);
  if (id === 'antigravity-cli') return checkAntigravity(root, deps);
  return checkGemini(deps);
}

function cachePath(root: string): string {
  return path.join(root, '.nativ', 'provider-state.json');
}

function readCache(root: string): Record<string, AccessResult> {
  try {
    return JSON.parse(fs.readFileSync(cachePath(root), 'utf8'));
  } catch {
    return {};
  }
}

function writeCache(root: string, cache: Record<string, AccessResult>): void {
  fs.mkdirSync(path.dirname(cachePath(root)), { recursive: true });
  fs.writeFileSync(cachePath(root), JSON.stringify(cache, null, 2));
}

/** Reports whether a provider can be used from presence signals only; no secret is read out. */
export async function checkAccess(
  root: string,
  id: CurrentProviderId,
  deps: AccessDeps = {},
): Promise<AccessResult> {
  const now = (deps.now ?? Date.now)();
  const cache = readCache(root);
  const hit = cache[id];
  if (!deps.fresh && hit && now - Date.parse(hit.checkedAt) < TTL_MS) return hit;
  const found = await probe(root, id, deps, now);
  if (found.state === 'unreachable' && hit) return hit;
  const result: AccessResult = { id, ...found, checkedAt: new Date(now).toISOString() };
  cache[id] = result;
  writeCache(root, cache);
  return result;
}

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mutateJsonFileSync, resolveState, statePath } from '../modules/state/index.js';
import { apiKeySource, type ApiKeyDeps, type ApiKeySource, type ApiProvider } from './api-key.js';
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
  /** Per variable: nativ variable or credential store entry, with its source. Never values. */
  sources?: Record<string, string>;
}

export interface AccessDeps extends ProviderDeps {
  /** Skips the cache read; the result is still cached. */
  fresh?: boolean;
  /** Probes without writing the cache, so no state is recorded. */
  readOnly?: boolean;
  /** Stat only; the file is never opened. */
  exists?: (file: string) => boolean;
  /** Injected credential store lookup; presence only, never the value. */
  keySource?: (provider: ApiProvider, deps: ApiKeyDeps) => ApiKeySource | null;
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
  'claude-api': ['NATIV_ANTHROPIC_API_KEY'],
  'openai-api': ['NATIV_OPENAI_API_KEY'],
  'gemini-api': ['NATIV_GEMINI_API_KEY'],
};
const CLI_BINARY: Partial<Record<CurrentProviderId, string>> = {
  'claude-cli': 'claude',
  'codex-cli': 'codex',
  'gemini-cli': 'gemini',
  'antigravity-cli': 'agy',
};
const NOT_INSTALLED: Probe = { state: 'not-installed', via: null, expiresAt: null };
const UNREACHABLE: Probe = { state: 'unreachable', via: null, expiresAt: null };

/** The NATIV_ variable that supplies a provider's key. */
export function apiKeyVariable(id: CurrentProviderId): string | undefined {
  return API_VARS[id]?.[0];
}

const STORE_ENTRY = 'credential store';

function checkApiKey(id: CurrentProviderId, deps: AccessDeps): Probe {
  const name = apiKeyVariable(id);
  if (!name) return { state: 'signed-out', via: null, expiresAt: null };
  const lookup = deps.keySource ?? apiKeySource;
  let source: string | null;
  try {
    source = lookup(id as ApiProvider, { env: deps.env });
  } catch (error) {
    if ((error as { code?: string }).code !== 'CREDENTIAL_STORE_UNAVAILABLE') throw error;
    const sources = { [STORE_ENTRY]: 'system credential store unavailable' };
    return { state: 'unreachable', via: null, expiresAt: null, sources };
  }
  if (source === 'nativ environment variable') {
    return { state: 'connected', via: 'api-key', expiresAt: null, variables: [name], sources: { [name]: source } };
  }
  if (source === 'system credential store') {
    return { state: 'connected', via: 'api-key', expiresAt: null, sources: { [STORE_ENTRY]: source } };
  }
  return { state: 'signed-out', via: null, expiresAt: null };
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
  if (!binary) return checkApiKey(id, deps);
  const hasBinary = deps.hasBinary ?? ((b: string) => findOnPath(b, deps.env ?? process.env) !== null);
  if (!hasBinary(binary)) return NOT_INSTALLED;
  if (id === 'claude-cli') return checkClaude(root, deps, now);
  if (id === 'codex-cli') return checkCodex(root, deps);
  if (id === 'antigravity-cli') return checkAntigravity(root, deps);
  return checkGemini(deps);
}

function cachePath(root: string): string {
  return statePath(resolveState(root), 'providerState');
}

function readCache(root: string): Record<string, AccessResult> {
  try {
    return JSON.parse(fs.readFileSync(cachePath(root), 'utf8'));
  } catch {
    return {};
  }
}

function writeCache(root: string, cache: Record<string, AccessResult>): void {
  updateProviderState(root, (state) => Object.assign(state, cache));
}

/** The whole provider state file as an object; empty when missing or unreadable. */
export function readProviderState(root: string): Record<string, unknown> {
  const raw: unknown = readCache(root);
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

/** Reads, changes and writes the provider state under the file lock, keeping every other key. */
export function updateProviderState(root: string, change: (state: Record<string, unknown>) => void): void {
  mutateJsonFileSync<Record<string, unknown>>(cachePath(root), change);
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
  if (deps.readOnly) return result;
  cache[id] = result;
  writeCache(root, cache);
  return result;
}

/** The cache file's raw bytes, or null when it does not exist yet. */
export function snapshotAccessCache(root: string): Buffer | null {
  const file = cachePath(root);
  return fs.existsSync(file) ? fs.readFileSync(file) : null;
}

/** Puts the cache back as a snapshot found it; a null snapshot removes the file. */
export function restoreAccessCache(root: string, before: Buffer | null): void {
  if (before === null) {
    fs.rmSync(cachePath(root), { force: true });
    return;
  }
  fs.mkdirSync(path.dirname(cachePath(root)), { recursive: true });
  fs.writeFileSync(cachePath(root), before);
}

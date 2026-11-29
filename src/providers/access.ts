import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { loadEnvFiles } from '../db/env-parser.js';
import type { CurrentProviderId, ProviderDeps, SpawnRequest, SpawnResult } from './types.js';

export type AccessState = 'connected' | 'signed-out' | 'expired' | 'not-installed';
export type AccessVia = 'subscription' | 'api-key' | null;

export interface AccessResult {
  id: CurrentProviderId;
  state: AccessState;
  via: AccessVia;
  expiresAt: string | null;
  checkedAt: string;
  /** Names only, never values. */
  variables?: string[];
}

export interface AccessDeps extends ProviderDeps {
  /** Stat only; the file is never opened. */
  exists?: (file: string) => boolean;
  /** Variable names set in .env files; values are dropped inside. */
  envFileNames?: (root: string) => string[];
  home?: string;
}

interface Probe {
  state: AccessState;
  via: AccessVia;
  expiresAt: string | null;
  variables?: string[];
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
};
const NOT_INSTALLED: Probe = { state: 'not-installed', via: null, expiresAt: null };

/** Finds an executable on PATH without a shell; on Windows tries the PATHEXT extensions. */
export function findOnPath(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): string | null {
  const win = platform === 'win32';
  const dirs = String(env.PATH ?? env.Path ?? '').split(win ? ';' : ':').filter(Boolean);
  const exts = win ? ['', ...String(env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';')] : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const file = path.join(dir, name + ext);
      if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
    }
  }
  return null;
}

function defaultSpawn(command: string, args: string[], request: SpawnRequest): Promise<SpawnResult> {
  const found = findOnPath(command, request.env);
  const blank = { code: null, stdout: '', stderr: '', timedOut: false };
  if (!found) return Promise.resolve({ ...blank, notFound: true } as SpawnResult);
  const script = /\.(cmd|bat)$/i.test(found);
  const file = script ? 'cmd.exe' : found;
  const argv = script ? ['/c', found, ...args] : args;
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let timedOut = false;
    const child = spawn(file, argv, { cwd: request.cwd, env: request.env, windowsHide: true });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, request.timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', () => {
      clearTimeout(timer);
      resolve({ ...blank, notFound: true } as SpawnResult);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code, stdout: out, stderr: err, timedOut } as SpawnResult);
    });
    child.stdin.end(request.input);
  });
}

function defaultEnvFileNames(root: string): string[] {
  try {
    const values = loadEnvFiles(root);
    return Object.keys(values).filter((k) => String(values[k] ?? '').trim().length > 0);
  } catch {
    return [];
  }
}

function checkApiKey(root: string, id: CurrentProviderId, deps: AccessDeps): Probe {
  const env = deps.env ?? process.env;
  const fromFiles = (deps.envFileNames ?? defaultEnvFileNames)(root);
  const found = (API_VARS[id] ?? []).filter(
    (name) => String(env[name] ?? '').trim().length > 0 || fromFiles.includes(name),
  );
  if (found.length === 0) return { state: 'signed-out', via: null, expiresAt: null };
  return { state: 'connected', via: 'api-key', expiresAt: null, variables: found };
}

async function runStatus(root: string, command: string, args: string[], deps: AccessDeps) {
  const request = { cwd: root, env: deps.env ?? process.env, input: '', timeoutMs: 10_000 };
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
  if (hit && now - Date.parse(hit.checkedAt) < TTL_MS) return hit;
  const found = await probe(root, id, deps, now);
  const result: AccessResult = { id, ...found, checkedAt: new Date(now).toISOString() };
  cache[id] = result;
  writeCache(root, cache);
  return result;
}

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PM_ONLY_VERBS, resolveStateHome } from '../modules/state/index.js';
import { readApiKey, saveApiKey, type CredentialDeps } from './credential-store.js';

// Signed single-use grants: the hook mints one for a PM-only verb, the command consumes it.
export const GRANT_TTL_MS = 60_000;
const KEY_PROVIDER_NAME = 'nativ-grant-key';
const KEY_FILE_NAME = 'grant.key';
const KEY_RE = /^[0-9a-f]{64}$/;
export const REFUSAL = 'Only the PM may run this; propose it instead.';

/** Returns the HMAC key, or null when none is available. Never log the value. */
export type KeyProvider = () => string | null;

/** The store calls and the nativ home, injectable so a test can simulate a missing store. */
export interface GrantKeyDeps {
  credentials?: CredentialDeps;
  home?: string;
}

export interface Grant {
  nonce: string;
  verb: string;
  argsHash: string;
  caller: string;
  sessionId: string;
  exp: number;
  sig: string;
}

export interface GrantRequest {
  dir: string;
  verb: string;
  args: string;
  keyProvider: KeyProvider;
  now?: number;
}

export interface MintRequest extends GrantRequest {
  caller: string;
  sessionId: string;
}

export type ConsumeResult = { ok: true } | { ok: false; reason: string };

const newKey = (): string => randomBytes(32).toString('hex');

// The key in the OS credential store, created on first use.
function storeKey(credentials?: CredentialDeps): string | null {
  try {
    const existing = readApiKey(KEY_PROVIDER_NAME, credentials);
    if (existing) return existing;
    const fresh = newKey();
    saveApiKey(KEY_PROVIDER_NAME, fresh, credentials);
    return fresh;
  } catch {
    return null; // no usable store, as on WSL: the key file takes over
  }
}

// Flag wx: when two processes race, one creates the file and the other reads its key.
function createKeyFile(file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(file, newKey(), { mode: 0o600, flag: 'wx' });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
  }
}

export type KeyLookup = { key: string } | { cause: string };

// An empty or partly written file is no key: a signature made with it would prove nothing.
function fileKey(home: string): KeyLookup {
  const file = path.join(home, KEY_FILE_NAME);
  try {
    if (!fs.existsSync(file)) createKeyFile(file);
    const key = fs.readFileSync(file, 'utf8').trim();
    if (KEY_RE.test(key)) return { key };
    return { cause: `nativ's signing key file ${file} is empty or not a valid key` };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? 'unknown error';
    return { cause: `nativ could not create or read its signing key at ${file} (${code})` };
  }
}

/** The grant key, or why none is available. The cause never holds the key. */
export function lookupGrantKey(deps: GrantKeyDeps = {}): KeyLookup {
  const stored = storeKey(deps.credentials);
  if (stored) return { key: stored };
  return fileKey(deps.home ?? resolveStateHome());
}

/** Production key: the OS credential store first, else grant.key in the nativ home. */
export function credentialStoreKey(deps: GrantKeyDeps = {}): string | null {
  const found = lookupGrantKey(deps);
  return 'key' in found ? found.key : null;
}

const hashArgs = (verb: string, args: string): string =>
  createHash('sha256').update(`${verb}\0${args}`).digest('hex');

function sign(key: string, g: Omit<Grant, 'sig'>): string {
  const body = [g.nonce, g.verb, g.argsHash, g.caller, g.sessionId, g.exp].join('\n');
  return createHmac('sha256', key).update(body).digest('hex');
}

const OPERATORS = new Set(['&&', '||', ';', '|', '&']);

// Splits shell text into words with quotes removed, as a shell would hand them to the command.
function shellWords(text: string): string[] {
  const words: string[] = [];
  let cur = '';
  let quote = '';
  let open = false;
  const flush = () => {
    if (open) words.push(cur);
    cur = '';
    open = false;
  };
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quote) {
      if (c === quote) quote = '';
      else if (c === '\\' && quote === '"' && /["\\$`]/.test(text[i + 1] ?? '')) cur += text[++i];
      else cur += c;
    } else if (c === '"' || c === "'") {
      quote = c;
      open = true;
    } else if (/\s/.test(c)) {
      flush();
    } else if (/[;&|]/.test(c)) {
      flush();
      const pair = text.slice(i, i + 2);
      const op = pair === '&&' || pair === '||' ? pair : c;
      words.push(op);
      i += op.length - 1;
    } else {
      cur += c;
      open = true;
    }
  }
  flush();
  return words;
}

function verbIn(words: string[]): { verb: string; args: string } | null {
  if (words[0] !== 'nativ') return null;
  const rest = words.slice(1);
  for (const verb of PM_ONLY_VERBS) {
    const parts = verb.split(' ');
    if (parts.every((p, i) => rest[i] === p)) {
      return { verb, args: rest.slice(parts.length).join(' ') };
    }
  }
  return null;
}

/** The PM-only verb a lone shell command runs, with its unquoted arguments, or null. */
export function pmVerbOf(command: string): { verb: string; args: string } | null {
  const words = shellWords(command);
  if (words.some((w) => OPERATORS.has(w))) return null;
  return verbIn(words);
}

/** True when a PM-only verb hides inside a command that chains several commands. */
export function pmVerbInCompound(command: string): boolean {
  const words = shellWords(command);
  if (!words.some((w) => OPERATORS.has(w))) return false;
  const segments: string[][] = [[]];
  for (const w of words) {
    if (OPERATORS.has(w)) segments.push([]);
    else segments[segments.length - 1].push(w);
  }
  return segments.some((s) => verbIn(s) !== null);
}

/** Writes a grant for a pm caller; any other caller, or no key, mints nothing. */
export function mintGrant(req: MintRequest): string | null {
  if (req.caller !== 'pm') return null;
  const key = req.keyProvider();
  if (!key) return null;
  const nonce = randomBytes(16).toString('hex');
  const body = {
    nonce, verb: req.verb, argsHash: hashArgs(req.verb, req.args), caller: 'pm',
    sessionId: req.sessionId, exp: (req.now ?? Date.now()) + GRANT_TTL_MS,
  };
  const grant: Grant = { ...body, sig: sign(key, body) };
  fs.mkdirSync(req.dir, { recursive: true });
  const file = path.join(req.dir, `${nonce}.json`);
  fs.writeFileSync(file, JSON.stringify(grant));
  return file;
}

function readGrant(file: string): Grant | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as Grant;
  } catch {
    return null;
  }
}

function sigMatches(key: string, g: Grant): boolean {
  if (typeof g.sig !== 'string') return false;
  const { sig, ...body } = g;
  const want = Buffer.from(sign(key, body));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

function isValid(key: string, g: Grant, req: GrantRequest): boolean {
  if (!sigMatches(key, g) || g.caller !== 'pm') return false;
  if (g.verb !== req.verb || g.argsHash !== hashArgs(req.verb, req.args)) return false;
  return g.exp > (req.now ?? Date.now());
}

/** Finds a valid grant for these args, deletes it, and approves once. Fails closed. */
export function consumeGrant(req: GrantRequest): ConsumeResult {
  const refuse = { ok: false, reason: REFUSAL } as const;
  const key = req.keyProvider();
  if (!key || !fs.existsSync(req.dir)) return refuse;
  for (const name of fs.readdirSync(req.dir)) {
    const file = path.join(req.dir, name);
    const grant = readGrant(file);
    if (!grant || !isValid(key, grant, req)) continue;
    try {
      fs.unlinkSync(file); // a lost race means another caller used it
    } catch {
      continue;
    }
    return { ok: true };
  }
  return refuse;
}

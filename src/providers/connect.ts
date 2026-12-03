import fs from 'node:fs';
import path from 'node:path';
import { refuseHeadless } from '../core/human-gate.js';
import { deleteApiKey, saveApiKey } from '../core/credential-store.js';
import { apiKeyVariable, checkAccess, type AccessResult } from './access.js';
import { listModels, type DiscoveredModel, type DiscoveryDeps } from './discovery.js';
import { startLogin, type LoginDeps, type LoginState } from './login.js';
import type { CurrentProviderId } from './types.js';

export interface ConnectInput {
  /** Write-only: used for API routes, never returned or put in an error. */
  apiKey?: string;
}

export interface ConnectDeps extends LoginDeps, DiscoveryDeps {
  /** Injected credential store save; defaults to the system store. */
  saveKey?: (provider: string, value: string) => { undo: () => void };
}

export interface ConnectResult {
  id: CurrentProviderId;
  state: LoginState;
  access: AccessResult | null;
  models: DiscoveredModel[];
  /** Fixed text naming why a connect failed. Never a key. */
  reason?: string;
}

interface ApiOutcome {
  state: LoginState;
  reason?: string;
}

const API_IDS: readonly string[] = ['claude-api', 'openai-api', 'gemini-api'];

/** Connects a provider, then re-checks access and refreshes its models on success. */
export async function connect(
  root: string,
  id: CurrentProviderId,
  input: ConnectInput = {},
  deps: ConnectDeps = {},
): Promise<ConnectResult> {
  const outcome: ApiOutcome = API_IDS.includes(id)
    ? await connectApi(root, id, input, deps)
    : { state: (await startLogin(root, id, deps)).state };
  const { state, reason } = outcome;
  if (state !== 'connected') {
    return reason ? { id, state, access: null, models: [], reason } : { id, state, access: null, models: [] };
  }
  const access = await checkAccess(root, id, { ...deps, fresh: true });
  const list = await listModels(root, id, { ...deps, refresh: true });
  return { id, state, access, models: list.models };
}

// Fixed texts only: a store error message never carries the key.
function storeReason(error: unknown, id: CurrentProviderId): string {
  const code = (error as { code?: string }).code;
  if (code === 'CREDENTIAL_STORE_UNAVAILABLE') {
    return `CREDENTIAL_STORE_UNAVAILABLE: set ${apiKeyVariable(id)} instead.`;
  }
  if (code === 'CREDENTIAL_STORE_INVALID') return 'CREDENTIAL_STORE_INVALID: the key cannot be saved.';
  throw error;
}

async function connectApi(
  root: string,
  id: CurrentProviderId,
  input: ConnectInput,
  deps: ConnectDeps,
): Promise<ApiOutcome> {
  const refuse = deps.refuse ?? ((c: string) => refuseHeadless(c));
  if (refuse(`connect ${id}`)) return { state: 'failed' };
  if (typeof input.apiKey !== 'string') return { state: 'failed' };
  const cacheFile = path.join(root, '.nativ', 'provider-state.json');
  const cacheBefore = fs.existsSync(cacheFile) ? fs.readFileSync(cacheFile) : null;
  let undo: () => void;
  try {
    undo = (deps.saveKey ?? ((p, v) => saveApiKey(p, v)))(id, input.apiKey).undo;
  } catch (error) {
    return { state: 'failed', reason: storeReason(error, id) };
  }
  let checked: AccessResult | null = null;
  try {
    checked = await checkAccess(root, id, { ...deps, fresh: true });
  } catch {
    // Fixed reason below: the raw error may carry a key.
  }
  if (checked?.state === 'connected') return { state: 'connected' };
  const undone = rollbackKey(undo);
  restoreCache(cacheFile, cacheBefore);
  if (!undone) return { state: 'failed', reason: UNDO_FAILED };
  if (checked === null) return { state: 'failed', reason: CHECK_FAILED };
  return { state: 'failed' };
}

const UNDO_FAILED = 'KEY_RESTORE_FAILED: the previous key may not be back; check the saved key.';
const CHECK_FAILED = 'ACCESS_CHECK_FAILED: the check crashed; the previous key was put back.';

// Returns false when the undo itself failed, so the caller can say so.
function rollbackKey(undo: () => void): boolean {
  try {
    undo();
    return true;
  } catch {
    return false;
  }
}

function restoreCache(cacheFile: string, before: Buffer | null): void {
  if (before === null) fs.rmSync(cacheFile, { force: true });
  else fs.writeFileSync(cacheFile, before);
}

export interface DisconnectDeps extends ConnectDeps {
  /** Injected credential store delete; true when a key was removed. */
  deleteKey?: (provider: string) => boolean;
}

export type DisconnectCode =
  | 'REFUSED'
  | 'LOGIN_UNSUPPORTED'
  | 'KEY_FROM_ENVIRONMENT'
  | 'CREDENTIAL_STORE_UNAVAILABLE'
  | 'CREDENTIAL_STORE_INVALID';

export interface DisconnectResult {
  id: CurrentProviderId;
  ok: boolean;
  removed: boolean;
  access: AccessResult | null;
  code?: DisconnectCode;
  /** Fixed text, never a key. */
  message: string;
}

function disconnectFail(id: CurrentProviderId, code: DisconnectCode, message: string): DisconnectResult {
  return { id, ok: false, removed: false, access: null, code, message };
}

/** Removes a saved API key, then re-checks access. Human only. */
export async function disconnect(
  root: string,
  id: CurrentProviderId,
  deps: DisconnectDeps = {},
): Promise<DisconnectResult> {
  const refuse = deps.refuse ?? ((c: string) => refuseHeadless(c));
  if (refuse(`disconnect ${id}`)) return disconnectFail(id, 'REFUSED', 'Only a person can disconnect a provider.');
  if (!API_IDS.includes(id)) {
    return disconnectFail(id, 'LOGIN_UNSUPPORTED', `${id} signs in through its own CLI; sign out there.`);
  }
  const variable = apiKeyVariable(id);
  const env = deps.env ?? process.env;
  if (variable && env[variable]) {
    return disconnectFail(id, 'KEY_FROM_ENVIRONMENT', `Set by ${variable}; unset it to disconnect.`);
  }
  let removed: boolean;
  try {
    removed = (deps.deleteKey ?? ((p) => deleteApiKey(p)))(id);
  } catch (error) {
    const reason = storeReason(error, id);
    return disconnectFail(id, reason.split(':')[0] as DisconnectCode, reason);
  }
  const access = await checkAccess(root, id, { ...deps, fresh: true });
  const message = removed ? `Removed the saved key for ${id}.` : `No saved key for ${id}; nothing to remove.`;
  return { id, ok: true, removed, access, message };
}

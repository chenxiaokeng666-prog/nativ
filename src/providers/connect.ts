import fs from 'node:fs';
import path from 'node:path';
import { refuseHeadless } from '../core/human-gate.js';
import { saveApiKey } from '../core/credential-store.js';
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
  const access = await checkAccess(root, id, { ...deps, fresh: true });
  if (access.state === 'connected') return { state: 'connected' };
  undo();
  if (cacheBefore === null) fs.rmSync(cacheFile, { force: true });
  else fs.writeFileSync(cacheFile, cacheBefore);
  return { state: 'failed' };
}

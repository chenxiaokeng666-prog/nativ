import fs from 'node:fs';
import path from 'node:path';
import { refuseHeadless } from '../core/human-gate.js';
import { writeApiKeyUndoable } from '../core/env-key-writer.js';
import { checkAccess, type AccessResult } from './access.js';
import { listModels, type DiscoveredModel, type DiscoveryDeps } from './discovery.js';
import { startLogin, type LoginDeps, type LoginState } from './login.js';
import type { CurrentProviderId } from './types.js';

export interface ConnectInput {
  /** Write-only: used for API routes, never returned or put in an error. */
  apiKey?: string;
}

export interface ConnectDeps extends LoginDeps, DiscoveryDeps {}

export interface ConnectResult {
  id: CurrentProviderId;
  state: LoginState;
  access: AccessResult | null;
  models: DiscoveredModel[];
}

const API_IDS: readonly string[] = ['claude-api', 'openai-api', 'gemini-api'];

/** Connects a provider, then re-checks access and refreshes its models on success. */
export async function connect(
  root: string,
  id: CurrentProviderId,
  input: ConnectInput = {},
  deps: ConnectDeps = {},
): Promise<ConnectResult> {
  const state = API_IDS.includes(id)
    ? await connectApi(root, id, input, deps)
    : (await startLogin(root, id, deps)).state;
  if (state !== 'connected') return { id, state, access: null, models: [] };
  const access = await checkAccess(root, id, { ...deps, fresh: true });
  const list = await listModels(root, id, { ...deps, refresh: true });
  return { id, state, access, models: list.models };
}

async function connectApi(
  root: string,
  id: CurrentProviderId,
  input: ConnectInput,
  deps: ConnectDeps,
): Promise<LoginState> {
  const refuse = deps.refuse ?? ((c: string) => refuseHeadless(c));
  if (refuse(`connect ${id}`)) return 'failed';
  if (typeof input.apiKey !== 'string') return 'failed';
  const { undo } = writeApiKeyUndoable(root, id, input.apiKey);
  const cacheFile = path.join(root, '.nativ', 'provider-state.json');
  const cacheBefore = fs.existsSync(cacheFile) ? fs.readFileSync(cacheFile) : null;
  const access = await checkAccess(root, id, { ...deps, fresh: true });
  if (access.state === 'connected') return 'connected';
  undo();
  if (cacheBefore === null) fs.rmSync(cacheFile, { force: true });
  else fs.writeFileSync(cacheFile, cacheBefore);
  return 'failed';
}

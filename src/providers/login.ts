import { refuseHeadless } from '../core/human-gate.js';
import { checkAccess, type AccessDeps } from './access.js';
import { defaultSpawn } from './spawn.js';
import type { CurrentProviderId } from './types.js';

export type LoginState = 'connecting' | 'waiting_browser' | 'connected' | 'failed' | 'unsupported';

export interface LoginResult {
  id: CurrentProviderId;
  state: LoginState;
  /** Short fixed phrase; never CLI output. */
  reason: string;
}

export interface LoginDeps extends AccessDeps {
  onState?: (state: LoginState) => void;
  /** Overrides the human gate in tests. */
  refuse?: (command: string) => boolean;
  timeoutMs?: number;
}

interface LoginCommand {
  command: string;
  args: string[];
}

// Antigravity has no login subcommand: its first run opens the browser sign-in.
const COMMANDS: Partial<Record<CurrentProviderId, LoginCommand>> = {
  'claude-cli': { command: 'claude', args: ['auth', 'login'] },
  'codex-cli': { command: 'codex', args: ['login'] },
  'antigravity-cli': { command: 'agy', args: [] },
};
const DEFAULT_TIMEOUT_MS = 300_000;
// Steps past the access cache window so the re-check runs for real.
const CACHE_SKIP_MS = 61_000;

/** Starts the CLI's own sign-in; the CLI output is dropped, only the exit and a re-check count. */
export async function startLogin(
  root: string,
  id: CurrentProviderId,
  deps: LoginDeps = {},
): Promise<LoginResult> {
  const refuse = deps.refuse ?? ((c: string) => refuseHeadless(c));
  if (refuse(`login ${id}`)) return { id, state: 'failed', reason: 'needs a person at a terminal' };
  const login = COMMANDS[id];
  if (!login) return { id, state: 'unsupported', reason: 'no confirmed sign-in command' };
  const emit = deps.onState ?? (() => undefined);
  emit('connecting');
  const run = deps.spawn ?? defaultSpawn;
  emit('waiting_browser');
  const result = await run(login.command, login.args, {
    cwd: root,
    env: deps.env ?? process.env,
    input: '',
    timeoutMs: deps.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  });
  if (result.notFound) return finish(id, 'failed', 'CLI not installed', emit);
  if (result.timedOut) return finish(id, 'failed', 'sign-in timed out', emit);
  const now = deps.now ?? Date.now;
  const access = await checkAccess(root, id, { ...deps, now: () => now() + CACHE_SKIP_MS });
  if (access.state === 'connected') return finish(id, 'connected', 'signed in', emit);
  return finish(id, 'failed', 'still signed out', emit);
}

function finish(
  id: CurrentProviderId,
  state: LoginState,
  reason: string,
  emit: (state: LoginState) => void,
): LoginResult {
  emit(state);
  return { id, state, reason };
}

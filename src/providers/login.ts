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
  pollMs?: number;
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
const POLL_MS = 3_000;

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
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const request = {
    cwd: root, env: deps.env ?? process.env, input: '', timeoutMs, signal: controller.signal,
  };
  const signIn = run(login.command, login.args, request).then((r) => ({ exited: r }));
  const poller = pollConnected(root, id, deps, timeoutMs);
  const first = await Promise.race([signIn, poller.done.then(() => ({ exited: null }))]);
  poller.stop();
  if (!first.exited) {
    // Connected before the CLI exited: stop its sign-in process instead of waiting for it.
    controller.abort();
    return finish(id, 'connected', 'signed in', emit);
  }
  const result = first.exited;
  if (result.notFound) return finish(id, 'failed', 'CLI not installed', emit);
  if (result.timedOut) return finish(id, 'failed', 'sign-in timed out', emit);
  const access = await checkAccess(root, id, { ...deps, fresh: true });
  if (access.state === 'connected') return finish(id, 'connected', 'signed in', emit);
  return finish(id, 'failed', 'still signed out', emit);
}

// Resolves once access reports connected; unreachable or signed-out polls keep waiting.
function pollConnected(root: string, id: CurrentProviderId, deps: LoginDeps, limitMs: number) {
  let stopped = false;
  const pollMs = deps.pollMs ?? POLL_MS;
  const done = (async () => {
    const until = Date.now() + limitMs;
    while (!stopped && Date.now() < until) {
      await new Promise((r) => setTimeout(r, pollMs));
      if (stopped) break;
      const access = await checkAccess(root, id, { ...deps, fresh: true });
      if (access.state === 'connected' && !stopped) return;
    }
    await new Promise(() => undefined);
  })();
  return { done, stop: () => { stopped = true; } };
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

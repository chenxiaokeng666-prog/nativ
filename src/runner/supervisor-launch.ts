import { spawn, type ChildProcess } from 'node:child_process';
import { raiseCard, type AttentionCard } from '../core/attention.js';
import { loadSettings } from '../core/settings/load.js';
import type { AccessMap, CatalogMap } from '../core/settings/role-check.js';
import type { SettingsRole } from '../core/settings/schema.js';
import { listModels } from '../providers/discovery.js';
import { normalizeProviderId, type CurrentProviderId } from '../providers/types.js';
import type { ClaudeStreamResult } from './cli-config.js';
import { detectLimit } from './limit.js';
import { selectLauncher, type SelectInput, type Selection } from './launchers/select.js';
import type { LaunchOutcome } from './launchers/types.js';

/** A command run also reports the signal that ended it. */
export type RunOutcome = LaunchOutcome & {
  signal?: NodeJS.Signals | null;
  /** Absolute reset time (epoch ms) when the limit message gave one. */
  resumeAt?: number | null;
};

export interface LaunchDeps {
  /** Access and catalog for the role's provider; defaults to provider discovery. */
  access?: (root: string, id: CurrentProviderId) => Promise<{ access: AccessMap; catalog: CatalogMap }>;
  /** Replaces selectLauncher; tests return fake launchers. */
  select?: (input: SelectInput) => Selection;
}

// No real Codex hook trust check exists yet, so every Codex run refuses with the sign-in card.
export function codexTrustNotChecked(): boolean {
  return false;
}

async function defaultAccess(root: string, id: CurrentProviderId) {
  const list = await listModels(root, id);
  return { access: { [id]: list.access } as AccessMap, catalog: { [id]: list } as CatalogMap };
}

export interface ChooseInput {
  root: string;
  role: SettingsRole;
  /** A custom runnerCommand or a resume command is set. */
  customCommand: boolean;
  runId?: string;
  taskId?: string;
}

/** Picks the launcher for the role. A custom command on claude-cli skips the access lookup. */
export async function chooseLauncher(input: ChooseInput, deps: LaunchDeps = {}): Promise<Selection> {
  const settings = loadSettings(input.root);
  const id = normalizeProviderId(settings.roles[input.role].provider);
  const skipAccess = input.customCommand && id === 'claude-cli';
  const loaded = skipAccess || !id
    ? { access: {} as AccessMap, catalog: {} as CatalogMap }
    : await (deps.access ?? defaultAccess)(input.root, id);
  const select = deps.select ?? selectLauncher;
  return select({
    root: input.root,
    settings,
    role: input.role,
    ...loaded,
    deps: { isTrusted: codexTrustNotChecked },
    runId: input.runId,
    taskId: input.taskId,
  });
}

/** What a command run reports back to the supervisor. */
export interface CommandSpec {
  cwd: string;
  env: NodeJS.ProcessEnv;
  prompt: string;
  onSpawn: (child: ChildProcess) => void;
  onStdout: (chunk: string) => void;
  onStderr: (chunk: string) => void;
  onError: (message: string) => void;
  onFlush: () => void;
  lastResult: () => ClaudeStreamResult | undefined;
  outputTail: () => string;
}

function commandOutcome(code: number | null, signal: NodeJS.Signals | null, spec: CommandSpec): RunOutcome {
  const base = { code, signal, retryAfterMs: null, sessionId: null };
  const result = spec.lastResult();
  if (code !== 0 || result?.isError) {
    const now = Date.now();
    const limit = detectLimit({
      resultIsError: result?.isError,
      apiErrorStatus: result?.apiErrorStatus ?? null,
      text: result?.resultText ?? '',
      stderr: code === 0 ? '' : spec.outputTail(),
    }, now);
    if (limit.limited) {
      const retryAfterMs = limit.resumeAt === null ? null : Math.max(0, limit.resumeAt - now);
      return { ...base, reason: 'limit', retryAfterMs, resumeAt: limit.resumeAt };
    }
  }
  return { ...base, reason: code === 0 ? 'done' : 'error' };
}

/** The claude-cli path with an explicit command: resumed and custom runs keep their command. */
export function startCommand(command: string, spec: CommandSpec): { child: ChildProcess; done: Promise<RunOutcome> } {
  const child = spawn(command, {
    cwd: spec.cwd,
    shell: true,
    // POSIX: a new process group so the killswitch can reap the whole agent tree.
    // Windows: detaching severs our stdio pipes, so we stay attached and use taskkill /T.
    detached: process.platform !== 'win32',
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: spec.env,
  });
  spec.onSpawn(child);
  // A runner that exits without reading its input must not crash us or fail the run.
  child.stdin?.on('error', () => {});
  child.stdin?.end(spec.prompt, 'utf8');
  child.stdout?.on('data', (chunk: Buffer) => spec.onStdout(chunk.toString()));
  child.stderr?.on('data', (chunk: Buffer) => spec.onStderr(chunk.toString()));
  const done = new Promise<RunOutcome>((resolve) => {
    child.on('error', (err) => spec.onError(err.message));
    child.on('close', (code, signal) => {
      // The final event may arrive without a trailing newline.
      spec.onFlush();
      resolve(commandOutcome(code, signal, spec));
    });
  });
  // The parent (studio server / CLI) must stay free to exit on its own terms.
  child.unref();
  return { child, done };
}

/** The sign-in card for a run that ended on a provider sign-in problem. */
export function raiseAuthCard(
  root: string,
  input: { provider: string; role: SettingsRole; runId: string; taskId: string; message?: string },
): AttentionCard {
  return raiseCard(root, {
    kind: 'provider_auth',
    provider: input.provider,
    roles: [input.role],
    runIds: [input.runId],
    taskIds: [input.taskId],
    message: input.message ?? `Your ${input.provider} sign-in needs attention.`,
    actions: [{ id: 'sign_in', label: 'Sign in', recommended: true }],
  });
}

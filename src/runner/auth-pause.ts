import { listCards, resolveCard } from '../core/attention.js';
import { listModels } from '../providers/discovery.js';
import { normalizeProviderId } from '../providers/types.js';
import type { TimerHandle } from './pause-resume.js';
import type { LaunchHandle } from './launchers/types.js';

export const AUTH_RECHECK_MS = 60_000;

export interface AuthWatchDeps {
  /** True when the provider is signed in again. Defaults to the provider access lookup. */
  check?: (provider: string) => Promise<boolean>;
  setTimer?: (fn: () => void, ms: number) => TimerHandle;
  /** Restarts one held task. */
  resume: (taskId: string) => void;
  /** Called when the sign-in check itself fails; the next tick tries again. */
  onError?: (provider: string, err: unknown) => void;
}

/** A live run the supervisor offers for a provider-wide stop. */
export interface LiveRun {
  taskId: string;
  provider: string | undefined;
  launch: LaunchHandle | null;
}

function defaultSetTimer(fn: () => void, ms: number): TimerHandle {
  const timer = setTimeout(fn, ms);
  timer.unref?.();
  return { clear: () => clearTimeout(timer) };
}

/** Tasks held for an expired sign-in, per provider, re-checked every minute. */
export class AuthWatch {
  private readonly held = new Map<string, Set<string>>();
  private timer: TimerHandle | null = null;
  private readonly stopping = new Set<string>();
  private readonly check: (provider: string) => Promise<boolean>;
  private readonly setTimer: (fn: () => void, ms: number) => TimerHandle;

  constructor(private readonly root: string, private readonly deps: AuthWatchDeps) {
    this.check = deps.check ?? ((provider) => this.defaultCheck(provider));
    this.setTimer = deps.setTimer ?? defaultSetTimer;
  }

  /** Holds a task until its provider signs in again. */
  hold(provider: string, taskId: string): void {
    const tasks = this.held.get(provider) ?? new Set<string>();
    tasks.add(taskId);
    this.held.set(provider, tasks);
    this.arm();
  }

  /** Asks the other live runs of a provider to stop after their step; they are held when they do. */
  stopSiblings(provider: string, live: LiveRun[], exceptTaskId: string): void {
    for (const run of live) {
      if (run.provider !== provider || run.taskId === exceptTaskId) continue;
      this.stopping.add(run.taskId);
      run.launch?.stop({ afterStep: true });
    }
  }

  /** True when a run that just stopped was asked to by a sign-in pause. */
  takeStopping(taskId: string): boolean {
    return this.stopping.delete(taskId);
  }

  /** Forgets a task that was resumed or stopped by hand. */
  release(taskId: string): void {
    for (const [provider, tasks] of this.held) {
      tasks.delete(taskId);
      if (tasks.size === 0) this.held.delete(provider);
    }
  }

  providers(): string[] {
    return [...this.held.keys()];
  }

  clear(): void {
    this.timer?.clear();
    this.timer = null;
  }

  private async defaultCheck(provider: string): Promise<boolean> {
    const id = normalizeProviderId(provider);
    if (!id) return false;
    const list = await listModels(this.root, id);
    return list.access.state === 'connected';
  }

  private arm(): void {
    if (this.timer || this.held.size === 0) return;
    this.timer = this.setTimer(() => void this.tick(), AUTH_RECHECK_MS);
  }

  private async tick(): Promise<void> {
    this.timer = null;
    for (const provider of this.providers()) await this.recheck(provider);
    this.arm();
  }

  private async recheck(provider: string): Promise<void> {
    let back = false;
    try {
      back = await this.check(provider);
    } catch (err) {
      this.deps.onError?.(provider, err);
      return;
    }
    if (!back) return;
    const tasks = [...(this.held.get(provider) ?? [])];
    this.held.delete(provider);
    this.resolveCards(provider);
    for (const taskId of tasks) this.deps.resume(taskId);
  }

  private resolveCards(provider: string): void {
    const open = listCards(this.root).filter((c) => c.kind === 'provider_auth' && c.provider === provider);
    for (const card of open) resolveCard(this.root, card.id);
  }
}

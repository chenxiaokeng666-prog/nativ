import type { TranscriptPart } from '../transcript.js';
import type { ClaudeStreamResult } from '../cli-config.js';

export type LaunchReason = 'done' | 'limit' | 'auth' | 'error' | 'stopped';

/** What a launcher needs to start one agent. Null model or effort passes no flag. */
export interface LaunchRequest {
  cwd: string;
  prompt: string;
  model: string | null;
  effort: string | null;
  env?: Record<string, string>;
  settingsFile?: string;
  onPart: (parts: TranscriptPart[]) => void;
  onUsage: (result: ClaudeStreamResult) => void;
  onStep: () => void;
  conversationId?: string | null;
  /** Returns the next queued owner message, or null when none is waiting. */
  nextMessage?: () => string | null;
}

export interface LaunchOutcome {
  code: number | null;
  reason: LaunchReason;
  retryAfterMs: number | null;
  sessionId: string | null;
  message?: string;
}

export interface LaunchHandle {
  /** With afterStep the agent finishes its current step first. */
  stop(options?: { afterStep?: boolean }): void;
  wait(): Promise<LaunchOutcome>;
}

export interface AgentLauncher {
  id: string;
  start(request: LaunchRequest): LaunchHandle;
}

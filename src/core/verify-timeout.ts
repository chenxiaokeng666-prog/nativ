import fs from 'node:fs';
import path from 'node:path';
import { resolveState, statePath } from './../modules/state/index.js';
import { resolveMainRoot } from './root-resolver.js';
import { parseJsonLoose } from './enforcement.js';
import { loadSettings } from './settings/load.js';

export type TimeoutSource = 'flag' | 'task' | 'config' | 'full-suite default' | 'default';
export interface VerifyTimeout {
  ms: number;
  source: TimeoutSource;
}

const MIN_MS = 1_000;
const MAX_MS = 3_600_000;
const FULL_SUITE = /^(npm (run )?test|pnpm test|yarn test|node tests[\/]run-all\.mjs)(\s|$)/;

/** True when any `&&` part of the command runs the whole test suite. */
export function runsFullSuite(command: string | undefined): boolean {
  return (command ?? '').split('&&').some((part) => FULL_SUITE.test(part.trim()));
}

function inRange(ms: unknown): ms is number {
  return typeof ms === 'number' && Number.isFinite(ms) && ms >= MIN_MS && ms <= MAX_MS;
}

function configTimeout(root: string): number | undefined {
  try {
    const file = statePath(resolveState(root), 'config');
    const ms = parseJsonLoose<{ verify?: { timeoutMs?: number } }>(fs.readFileSync(file, 'utf8'))
      ?.verify?.timeoutMs;
    return inRange(ms) ? ms : undefined;
  } catch {
    return undefined; // no config file means no override
  }
}

function isBlankConfig(root: string): boolean {
  const file = statePath(resolveState(root), 'config');
  if (!fs.existsSync(file)) return false;
  try {
    return !fs.readFileSync(file, 'utf8').trim();
  } catch (err: any) {
    throw new Error(`.nativ/config.json cannot be read (${err.message})`);
  }
}

/** Picks the gate limit: flag, task, config, then the full-suite or plain default. */
export function resolveVerifyTimeout(
  root: string,
  task: { verifyTimeoutMs?: number; verificationCommand?: string },
  override?: number,
): VerifyTimeout {
  if (override !== undefined && override > 0) return { ms: override, source: 'flag' };
  if (inRange(task.verifyTimeoutMs)) return { ms: task.verifyTimeoutMs, source: 'task' };
  const fromConfig = configTimeout(root);
  if (fromConfig !== undefined) return { ms: fromConfig, source: 'config' };
  // An invalid checks.* value throws the settings error naming the key.
  const mainRoot = resolveMainRoot(root);
  if (isBlankConfig(mainRoot)) throw new Error('.nativ/config.json is empty');
  const checks = loadSettings(mainRoot).checks;
  if (runsFullSuite(task.verificationCommand)) {
    return { ms: checks.fullSuiteGateSeconds * 1000, source: 'full-suite default' };
  }
  return { ms: checks.timeoutSeconds * 1000, source: 'default' };
}

export function formatDuration(ms: number): string {
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}m ${total % 60}s`;
}

/** True when the executor killed the check for running past its limit. */
export function isTimeout(error: string | undefined): boolean {
  return /^Command timed out after \d+ms/.test(error ?? '');
}

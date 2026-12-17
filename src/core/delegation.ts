import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { resolveState, statePath } from '../modules/state/index.js';

export type DelegationScope = 'plan-change' | 'lesson' | 'release-blocked-task';

export const DELEGATION_SCOPES: readonly DelegationScope[] = [
  'plan-change', 'lesson', 'release-blocked-task',
];

export interface Delegation {
  id: string;
  by: string;
  at: string;
  until: string;
  scope: DelegationScope[];
}

export interface GrantInput {
  by: string;
  scope?: DelegationScope[];
  until?: string;
  now?: Date;
}

const HOUR_MS = 60 * 60 * 1000;
export const DEFAULT_DELEGATION_MS = 24 * HOUR_MS;
export const MAX_DELEGATION_MS = 14 * 24 * HOUR_MS;

function delegationFile(root: string): string {
  return statePath(resolveState(root), 'delegation');
}

function isDelegation(value: unknown): value is Delegation {
  const d = value as Delegation | null;
  if (!d || typeof d !== 'object') return false;
  if (typeof d.id !== 'string' || typeof d.by !== 'string') return false;
  if (typeof d.at !== 'string' || typeof d.until !== 'string') return false;
  if (!Array.isArray(d.scope)) return false;
  return d.scope.every((s) => DELEGATION_SCOPES.includes(s));
}

// A missing, unreadable or malformed file counts as no delegation.
export function readDelegation(root: string): Delegation | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(delegationFile(root), 'utf8'));
    return isDelegation(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

const DURATION_UNIT_MS: Record<string, number> = { m: 60 * 1000, h: HOUR_MS, d: 24 * HOUR_MS };

function resolveUntil(input: GrantInput, now: Date): Date {
  if (!input.until) return new Date(now.getTime() + DEFAULT_DELEGATION_MS);
  const text = input.until.trim();
  const duration = /^(\d+)([mhd])$/.exec(text);
  if (duration) {
    const ms = Number(duration[1]) * DURATION_UNIT_MS[duration[2]];
    return new Date(now.getTime() + ms);
  }
  const until = new Date(text);
  if (Number.isNaN(until.getTime())) {
    throw new Error(
      `Invalid delegation end: ${input.until}. `
        + 'Use a duration (90m, 24h, 3d) or a date (2026-12-31).',
    );
  }
  return until;
}

export function grantDelegation(root: string, input: GrantInput): Delegation {
  const now = input.now ?? new Date();
  const until = resolveUntil(input, now);
  if (until.getTime() <= now.getTime()) throw new Error('Delegation end date is in the past');
  if (until.getTime() - now.getTime() > MAX_DELEGATION_MS) {
    throw new Error('Delegation end date is beyond the 14 day limit');
  }
  const scope = input.scope ?? [...DELEGATION_SCOPES];
  const unknown = scope.filter((s) => !DELEGATION_SCOPES.includes(s));
  if (unknown.length > 0 || scope.length === 0) {
    throw new Error(`Invalid delegation scope: ${scope.join(', ') || '(empty)'}`);
  }
  const record: Delegation = {
    id: `deleg-${crypto.randomBytes(4).toString('hex')}`,
    by: input.by,
    at: now.toISOString(),
    until: until.toISOString(),
    scope,
  };
  const file = delegationFile(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(record, null, 2));
  fs.renameSync(tmp, file);
  return record;
}

export function revokeDelegation(root: string): boolean {
  const file = delegationFile(root);
  if (!fs.existsSync(file)) return false;
  fs.rmSync(file);
  return true;
}

export function activeDelegation(
  root: string,
  scope: DelegationScope,
  now: Date = new Date(),
): Delegation | null {
  const record = readDelegation(root);
  if (!record) return null;
  const until = new Date(record.until).getTime();
  if (Number.isNaN(until) || now.getTime() >= until) return null;
  return record.scope.includes(scope) ? record : null;
}

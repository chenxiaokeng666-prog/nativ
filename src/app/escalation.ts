// Escalation use case: the architect resolves an escalation. Returns data, never prints.
import { resolveEscalation } from '../modules/governance/index.js';
import type { ResolveDone } from '../modules/governance/index.js';
import { refused, type Refused } from './task-shared.js';

export type ResolveEscalationResult = ResolveDone | Refused;

export function resolveEscalationCase(input: {
  root: string; escalationId: string; notes?: string; release?: boolean;
}): ResolveEscalationResult {
  const { root, escalationId, notes, release } = input;
  const result = resolveEscalation(root, { escalationId, notes, release });
  if (!result.ok) return refused('refused', result.message);
  return result;
}

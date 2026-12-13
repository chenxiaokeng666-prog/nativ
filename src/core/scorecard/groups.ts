// Groups scores by role and model; a missing role or model is kept as null.
import type { ScorecardBy, ScorecardGroup } from './types.js';

// The main chat session is the project manager, so "main" and "pm" share one group.
// A key without role or model means "not grouped by this"; null means "not recorded".
export function groupKey(
  by: ScorecardBy,
  role: string | null,
  model: string | null,
  effort?: string | null,
): ScorecardGroup['key'] {
  const key: ScorecardGroup['key'] = {};
  if (by === 'effort') {
    key.effort = effort ?? 'unknown';
    return key;
  }
  if (by !== 'model') key.role = role === 'main' ? 'pm' : role;
  if (by !== 'role') key.model = model;
  return key;
}

function newGroup(key: ScorecardGroup['key']): ScorecardGroup {
  return {
    key, tasks: 0, fewTasks: true, firstTry: { passed: 0, of: 0, percent: null },
    gate: 0, flake: 0, noCheck: 0, violations: { tasksWithAny: 0, byRule: {} },
    tokens: { fresh: 0, cacheRead: 0 }, costUsd: null,
    findings: { high: 0, medium: 0, low: 0 }, fixes: 0, shapePer100Lines: null,
    decisions: { made: 0, undone: 0 },
  };
}

export class Groups {
  private map = new Map<string, ScorecardGroup>();
  constructor(private by: ScorecardBy) {}
  get(role: string | null, model: string | null, effort?: string | null): ScorecardGroup {
    const key = groupKey(this.by, role, model, effort);
    // JSON keeps a null apart from any real name, even "null".
    const id = JSON.stringify(key);
    if (!this.map.has(id)) this.map.set(id, newGroup(key));
    return this.map.get(id) as ScorecardGroup;
  }
  all(): ScorecardGroup[] { return [...this.map.values()]; }
}


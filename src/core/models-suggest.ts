// Pure advice: the cheapest model that passes first try often enough, per role and task kind.
export interface SuggestAttempt {
  role: string | null;
  model: string | null;
  kind: string;
  firstTry: boolean | null;
  costUsd: number | null;
}

export interface SuggestOptions {
  threshold?: number;
  minAttempts?: number;
  role?: string;
  kind?: string;
}

export interface SuggestCandidate {
  model: string;
  attempts: number;
  passRate: number;
  avgCostUsd: number | null;
}

export interface SuggestRow {
  role: string;
  kind: string;
  suggestion: SuggestCandidate | null;
  note: string | null;
}

export const DEFAULT_THRESHOLD = 0.8;
export const DEFAULT_MIN_ATTEMPTS = 5;

function candidatesOf(list: SuggestAttempt[]): SuggestCandidate[] {
  const byModel = new Map<string, SuggestAttempt[]>();
  for (const a of list) {
    if (!a.model) continue;
    byModel.set(a.model, [...(byModel.get(a.model) ?? []), a]);
  }
  return [...byModel].map(([model, items]) => {
    const passed = items.filter((a) => a.firstTry === true).length;
    const costs = items.map((a) => a.costUsd).filter((c): c is number => c !== null);
    const total = costs.reduce((sum, c) => sum + c, 0);
    return {
      model, attempts: items.length, passRate: passed / items.length,
      avgCostUsd: costs.length ? total / costs.length : null,
    };
  });
}

function cheaper(a: SuggestCandidate, b: SuggestCandidate): number {
  return (a.avgCostUsd ?? Infinity) - (b.avgCostUsd ?? Infinity) || b.passRate - a.passRate;
}

function rowOf(
  role: string, kind: string, list: SuggestAttempt[], o: Required<SuggestOptions>,
): SuggestRow {
  const enough = candidatesOf(list).filter((c) => c.attempts >= o.minAttempts);
  if (!enough.length) return { role, kind, suggestion: null, note: 'not enough data' };
  const passing = enough.filter((c) => c.passRate >= o.threshold && c.avgCostUsd !== null);
  if (!passing.length) {
    return { role, kind, suggestion: null, note: 'no model passes first try often enough' };
  }
  return { role, kind, suggestion: passing.sort(cheaper)[0], note: null };
}

export function suggestModels(
  attempts: SuggestAttempt[], options: SuggestOptions = {},
): SuggestRow[] {
  const o = {
    threshold: DEFAULT_THRESHOLD, minAttempts: DEFAULT_MIN_ATTEMPTS, role: '', kind: '', ...options,
  } as Required<SuggestOptions>;
  const groups = new Map<string, SuggestAttempt[]>();
  for (const a of attempts) {
    if (!a.role || a.firstTry === null) continue;
    if (o.role && a.role !== o.role) continue;
    if (o.kind && a.kind !== o.kind) continue;
    const key = JSON.stringify([a.role, a.kind]);
    groups.set(key, [...(groups.get(key) ?? []), a]);
  }
  const rows = [...groups].map(([key, list]) => {
    const [role, kind] = JSON.parse(key) as [string, string];
    return rowOf(role, kind, list, o);
  });
  return rows.sort((a, b) => a.role.localeCompare(b.role) || a.kind.localeCompare(b.kind));
}

export function formatSuggestions(rows: SuggestRow[]): string {
  const lines = ['Model suggestions (advice only; routing is not a guardrail)'];
  if (!rows.length) lines.push('  not enough data: no scored tasks yet');
  for (const r of rows) {
    const s = r.suggestion;
    let text = r.note;
    if (s) {
      const pct = Math.round(s.passRate * 100);
      const avg = (s.avgCostUsd ?? 0).toFixed(2);
      text = `${s.model} (${pct}% first try of ${s.attempts}, avg $${avg})`;
    }
    lines.push(`  ${r.role} / ${r.kind}: ${text}`);
  }
  return lines.join('\n');
}

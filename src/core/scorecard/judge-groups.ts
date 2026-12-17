// Mean judge score per doer role and per doer model, for the scorecard.
export interface JudgedRecord {
  status: string;
  score?: number;
  doer?: { role: string; model: string | null };
}

export interface JudgeGroup {
  name: string;
  tasks: number;
  mean: number;
}

export interface JudgeGroups {
  byRole: JudgeGroup[];
  byModel: JudgeGroup[];
}

function mean(by: Map<string, number[]>): JudgeGroup[] {
  return [...by].map(([name, scores]) => ({
    name,
    tasks: scores.length,
    mean: scores.reduce((sum, s) => sum + s, 0) / scores.length,
  }));
}

/** Only judged records with a score and a recorded doer count; not measured ones are left out. */
export function judgeGroups(records: JudgedRecord[]): JudgeGroups {
  const byRole = new Map<string, number[]>();
  const byModel = new Map<string, number[]>();
  for (const r of records) {
    if (r.status !== 'judged' || typeof r.score !== 'number' || !r.doer) continue;
    const role = r.doer.role === 'main' ? 'pm' : r.doer.role;
    byRole.set(role, [...(byRole.get(role) ?? []), r.score]);
    const model = r.doer.model ?? 'model not recorded';
    byModel.set(model, [...(byModel.get(model) ?? []), r.score]);
  }
  return { byRole: mean(byRole), byModel: mean(byModel) };
}

function lines(title: string, groups: JudgeGroup[]): string[] {
  return groups.map((g) => `  ${title} ${g.name}: ${g.mean.toFixed(2)} (${g.tasks} tasks)`);
}

/** Empty when nothing was judged. */
export function judgeGroupsText(groups: JudgeGroups): string {
  if (!groups.byRole.length) return '';
  return ['Judge score', ...lines('role', groups.byRole), ...lines('model', groups.byModel)].join('\n');
}

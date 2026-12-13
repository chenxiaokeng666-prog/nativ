export interface BaselineTask {
  role: string | null;
  files: string[];
  finishedAt: string;
  firstTry: boolean | null;
}

export interface BaselineQuery {
  role: string;
  files: string[];
  before: string;
}

function area(file: string): string {
  return file.split('/').slice(0, 2).join('/');
}

// First-try pass rate of earlier tasks with the same role and file area.
export function lessonBaseline(tasks: BaselineTask[], query: BaselineQuery): number {
  const areas = new Set(query.files.map(area));
  const cutoff = Date.parse(query.before);
  const matching = tasks.filter((t) => t.firstTry !== null
    && t.role === query.role
    && Date.parse(t.finishedAt) < cutoff
    && t.files.some((f) => areas.has(area(f))));
  if (matching.length === 0) return 0;
  return matching.filter((t) => t.firstTry).length / matching.length;
}

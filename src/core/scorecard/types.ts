// Scorecard shapes; see .ai/api_contracts.json (TaskScore, ScorecardGroup, Scorecard).
export type AttemptClass = 'pass' | 'gate' | 'flake' | 'fail' | 'skipped';
export type FixReason = 'regression' | 'finding' | 'gap';
export type ScorecardBy = 'role' | 'model' | 'both' | 'effort';

export interface ScoreTask {
  id: string;
  milestoneId: string;
  targetFiles: string[];
  completed?: boolean;
  fixes?: { taskId: string; reason: FixReason };
}

export interface Doer {
  role: string | null;
  model: string | null;
  lane: string | null;
  effort?: string | null;
}

export interface TokenTotals {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  fresh: number;
}

export interface TaskTime {
  wallMs: number;
  activeMs: number;
  verifyMs: number;
  waitPmMs: number;
  waitHumanMs: number;
  byRole: Record<string, number>;
}

export interface TaskScore {
  taskId: string;
  milestoneId: string;
  doer: Doer;
  attempts: Array<{ at: string; pass: boolean; class: AttemptClass }>;
  firstTry: boolean | null;
  attemptsToPass: number | null;
  violations: Record<string, number> & { late: number };
  tokens: TokenTotals;
  costUsd: number | null;
  shape: { issues: number; byKind: Record<string, number> };
  lines: { added: number; removed: number } | null;
  findings: Record<string, { high: number; medium: number; low: number }>;
  fixedBy: Array<{ taskId: string; reason: FixReason }>;
  time?: TaskTime | null;
}

export interface ScorecardGroup {
  // Absent means not grouped by it; null means grouped but not recorded.
  key: { role?: string | null; model?: string | null; effort?: string };
  tasks: number;
  fewTasks: boolean;
  firstTry: { passed: number; of: number; percent: number | null };
  gate: number;
  flake: number;
  noCheck: number;
  violations: { tasksWithAny: number; byRule: Record<string, number> };
  tokens: { fresh: number; cacheRead: number };
  costUsd: number | null;
  findings: { high: number; medium: number; low: number };
  fixes: number;
  shapePer100Lines: number | null;
  decisions: { made: number; undone: number };
  time?: { medianWallMs: number | null; medianActiveMs: number | null };
}

export interface Scorecard {
  by: ScorecardBy;
  groups: ScorecardGroup[];
  unattributedViolations: number;
  notRecorded: { count: number; taskIds: string[] };
  limits: {
    hitsByDay: Array<{ day: string; hits: number }>;
    tokensBeforeHit: Array<{ at: string; fresh: number }>;
  };
  notMeasured: string[];
}

export interface FoldResult {
  scorecard: Scorecard;
  tasks: TaskScore[];
}

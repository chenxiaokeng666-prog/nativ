// Suggested task size from facts nativ already has: no model is asked.
import { matchesTarget } from '../modules/state/index.js';

export type SizeComplexity = 'simple' | 'standard' | 'complex';
export type SizeRisk = 'high' | 'medium' | 'low';

export interface SizeFile {
  path: string;
  risk: SizeRisk;
  /** Whether the task's check names this file or its test. */
  covered: boolean;
}

export interface SizeFacts {
  files: SizeFile[];
  failedAttempts: number;
  findings: number;
  hasCheck: boolean;
}

export interface SizeSuggestion {
  complexity: SizeComplexity;
  score: number;
  reasons: string[];
  hasHistory: boolean;
}

/** Points at or above these give the size. */
const COMPLEX_AT = 4;
const STANDARD_AT = 2;

const MANY_FILES = 5;
const SEVERAL_FILES = 3;

/** True when the command text names the file's path or its name without extension. */
export function commandCovers(command: string, file: string): boolean {
  if (!command.trim()) return false;
  const normal = file.replace(/\\/g, '/');
  if (command.includes(normal)) return true;
  const base = normal.split('/').pop() ?? normal;
  const stem = base.replace(/\.[^.]+$/, '');
  return stem.length > 0 && command.includes(stem);
}

function fileCountPoints(count: number, reasons: string[]): number {
  if (count > MANY_FILES) {
    reasons.push(`${count} target files (over ${MANY_FILES}): +2`);
    return 2;
  }
  if (count >= SEVERAL_FILES) {
    reasons.push(`${count} target files: +1`);
    return 1;
  }
  reasons.push(`${count} target file${count === 1 ? '' : 's'}: +0`);
  return 0;
}

function riskPoints(files: SizeFile[], reasons: string[]): number {
  const high = files.filter((f) => f.risk === 'high');
  const medium = files.filter((f) => f.risk === 'medium');
  if (high.length) {
    reasons.push(`High-risk file${high.length === 1 ? '' : 's'}: ${high.map((f) => f.path).join(', ')}: +2`);
    return 2;
  }
  if (medium.length) {
    reasons.push(`Medium-risk file${medium.length === 1 ? '' : 's'}: ${medium.map((f) => f.path).join(', ')}: +1`);
    return 1;
  }
  reasons.push('No risky file paths: +0');
  return 0;
}

function historyPoints(facts: SizeFacts, reasons: string[]): number {
  let points = 0;
  if (facts.failedAttempts > 0) {
    const add = facts.failedAttempts >= 3 ? 2 : 1;
    reasons.push(`${facts.failedAttempts} past failed attempt(s) on these files: +${add}`);
    points += add;
  }
  if (facts.findings > 0) {
    reasons.push(`${facts.findings} past finding(s) on these files: +1`);
    points += 1;
  }
  return points;
}

function coveragePoints(facts: SizeFacts, reasons: string[]): number {
  if (!facts.hasCheck) {
    reasons.push('No check on the task: +1');
    return 1;
  }
  const loose = facts.files.filter((f) => !f.covered);
  if (loose.length === 0) return 0;
  reasons.push(`Check does not name: ${loose.map((f) => f.path).join(', ')}: +1`);
  return 1;
}

export function suggestComplexity(facts: SizeFacts): SizeSuggestion {
  const reasons: string[] = [];
  const hasHistory = facts.failedAttempts > 0 || facts.findings > 0;
  let score = fileCountPoints(facts.files.length, reasons);
  score += riskPoints(facts.files, reasons);
  score += historyPoints(facts, reasons);
  if (!hasHistory) reasons.push('No history on these files: size from file count, risk and check only');
  score += coveragePoints(facts, reasons);
  const complexity = score >= COMPLEX_AT ? 'complex' : score >= STANDARD_AT ? 'standard' : 'simple';
  return { complexity, score, reasons, hasHistory };
}

/** Minimal event shape this module reads. */
export interface SizeEvent {
  kind: string;
  task?: { id: string };
  data: object;
}

export interface SizeHistory { failedAttempts: number; findings: number }

function overlaps(a: string, b: string): boolean {
  return a === b || matchesTarget(a, b) || matchesTarget(b, a);
}

/** Failed gate runs and findings from tasks (or finding paths) that touch the given files. */
export function historyFor(
  events: SizeEvent[],
  taskFiles: Map<string, string[]>,
  files: string[],
): SizeHistory {
  const touches = (list: string[]) => list.some((t) => files.some((f) => overlaps(f, t)));
  let failedAttempts = 0;
  const findingIds = new Set<string>();
  for (const event of events) {
    const e = { kind: event.kind, task: event.task, data: event.data as Record<string, unknown> };
    const mine = touches(taskFiles.get(e.task?.id ?? '') ?? []);
    if (e.kind === 'verify' && e.data.pass === false && !e.data.skipped && mine) failedAttempts++;
    if (e.kind !== 'finding') continue;
    const where = typeof e.data.path === 'string' ? touches([e.data.path]) : false;
    if (mine || where) findingIds.add(String(e.data.id));
  }
  return { failedAttempts, findings: findingIds.size };
}

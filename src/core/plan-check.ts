import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { resolveSpecSlices } from './spec-slices.js';
import { isSettled } from './plan-status.js';
import type { MasterPlan, MasterPlanTask } from '../scanner/types.js';

/** nativ · Read-only plan check shared by validate, task add and task start.
 * Each finding names its rule and says in plain words what to fix. */

export type PlanCheckRule =
  | 'verify-test-scope'
  | 'build-before-dist'
  | 'spec-anchor-missing'
  | 'protected-section-conflict'
  | 'allow-reason-anchor';

export interface PlanCheckFinding {
  rule: PlanCheckRule;
  taskId: string;
  message: string;
}

const TEST_FILE = /(?:^|[\s"'=])(tests\/[\w./-]+\.(?:mjs|cjs|js|ts))/g;
const DIST_IMPORT = /from\s+['"][./]*dist\/|import\(\s*['"][./]*dist\//;
const SPEC_REF = /([\w./-]+\.(?:md|json))#([^\s)\]'",;]+)/g;
const PROTECTED_MARK = '<!-- nativ:protected -->';
const FORBIDDEN_LINE = /^\s*[-*]\s*forbidden:\s*(.+?)\s*$/i;

/** Test files a verify command runs, by path. */
export function verifyTestFiles(command: string): string[] {
  const found = [...command.matchAll(TEST_FILE)].map((m) => m[1]);
  return [...new Set(found)];
}

function isTracked(root: string, rel: string): boolean {
  const r = spawnSync('git', ['ls-files', '--error-unmatch', '--', rel], { cwd: root, encoding: 'utf8' });
  return r.status === 0;
}

function milestoneOf(plan: MasterPlan, taskId: string) {
  return plan.milestones.find((m) => m.tasks.some((t) => t.id === taskId));
}

function claimedByOther(plan: MasterPlan, task: MasterPlanTask, rel: string): string | null {
  const milestone = milestoneOf(plan, task.id);
  for (const other of milestone?.tasks ?? []) {
    if (other.id === task.id || isSettled(other)) continue;
    const files = [...other.targetFiles, ...(other.retiresTests ?? [])];
    if (files.includes(rel)) return other.id;
  }
  return null;
}

// Files that tasks the given task depends on, directly or not, create, change or retire.
function dependencyFiles(plan: MasterPlan, task: MasterPlanTask): Set<string> {
  const byId = new Map(plan.milestones.flatMap((m) => m.tasks).map((t) => [t.id, t]));
  const files = new Set<string>();
  const seen = new Set<string>();
  const queue = [...(task.dependencies ?? [])];
  while (queue.length) {
    const dep = byId.get(queue.pop() as string);
    if (!dep || seen.has(dep.id)) continue;
    seen.add(dep.id);
    for (const f of [...dep.targetFiles, ...(dep.retiresTests ?? [])]) files.add(f);
    queue.push(...(dep.dependencies ?? []));
  }
  return files;
}

function checkTestScope(plan: MasterPlan, task: MasterPlanTask, root: string): PlanCheckFinding[] {
  const findings: PlanCheckFinding[] = [];
  const fromDependencies = dependencyFiles(plan, task);
  for (const rel of verifyTestFiles(task.verificationCommand)) {
    if (task.targetFiles.includes(rel) || fromDependencies.has(rel)) continue;
    const add = (message: string) => findings.push({ rule: 'verify-test-scope', taskId: task.id, message });
    if (!isTracked(root, rel)) {
      add(`The verify command runs ${rel}, which is not in targetFiles and not tracked by git.`);
      continue;
    }
    const owner = claimedByOther(plan, task, rel);
    if (owner) add(`The verify command runs ${rel}, which open task ${owner} changes or retires.`);
  }
  return findings;
}

function importsDist(root: string, rel: string): boolean {
  try {
    return DIST_IMPORT.test(fs.readFileSync(path.join(root, rel), 'utf8'));
  } catch {
    return false; // a missing test file is rule 1's finding, not this one's
  }
}

function checkBuildFirst(task: MasterPlanTask, root: string): PlanCheckFinding[] {
  const command = task.verificationCommand.trim();
  if (command.startsWith('npm run build')) return [];
  const runsDist = /(?:^|[\s"'/])dist\//.test(command)
    || verifyTestFiles(command).some((rel) => importsDist(root, rel));
  if (!runsDist) return [];
  const message = 'The verify command runs code under dist/ but does not start with npm run build.';
  return [{ rule: 'build-before-dist', taskId: task.id, message }];
}

function checkAnchors(task: MasterPlanTask, root: string): PlanCheckFinding[] {
  const warnings = resolveSpecSlices(root, task.specRefs).warnings;
  return warnings.map((w) => ({ rule: 'spec-anchor-missing' as const, taskId: task.id, message: w }));
}

function taskText(task: MasterPlanTask): string {
  const parts = [task.title, task.description, task.notes ?? '', ...(task.acceptanceCriteria ?? [])];
  return parts.join('\n').toLowerCase();
}

// A cited section marked protected lists "- Forbidden: <phrase>" lines; the task may not ask for one.
function checkProtected(task: MasterPlanTask, root: string): PlanCheckFinding[] {
  const findings: PlanCheckFinding[] = [];
  const text = taskText(task);
  for (const slice of resolveSpecSlices(root, task.specRefs, { maxChars: 1e6 }).slices) {
    if (!slice.text.includes(PROTECTED_MARK)) continue;
    for (const line of slice.text.split(/\r?\n/)) {
      const phrase = FORBIDDEN_LINE.exec(line)?.[1];
      if (!phrase || !text.includes(phrase.toLowerCase())) continue;
      const message = `The task asks for "${phrase}", which protected section ${slice.ref} forbids.`;
      findings.push({ rule: 'protected-section-conflict', taskId: task.id, message });
    }
  }
  return findings;
}

// An allow-list line in the task's text must cite at least one anchor, and each must exist.
function checkAllowReasons(task: MasterPlanTask, root: string): PlanCheckFinding[] {
  const findings: PlanCheckFinding[] = [];
  const add = (message: string) => findings.push({ rule: 'allow-reason-anchor', taskId: task.id, message });
  const lines = [task.description, task.notes ?? '', ...(task.acceptanceCriteria ?? [])]
    .flatMap((t) => t.split(/\r?\n/))
    .filter((l) => /^\s*(?:[-*]\s+)?allow(?:ed|-list)?\s*:/i.test(l));
  for (const line of lines) {
    const refs = [...line.matchAll(SPEC_REF)].map((m) => `${m[1]}#${m[2]}`);
    if (!refs.length) {
      add(`The allow-list reason "${line.trim()}" names no spec anchor.`);
      continue;
    }
    for (const w of resolveSpecSlices(root, refs).warnings) add(`Allow-list reason: ${w}`);
  }
  return findings;
}

/** Runs every plan rule on one task. Reads the plan, spec files and git; never writes. */
export function checkTask(plan: MasterPlan, task: MasterPlanTask, root: string): PlanCheckFinding[] {
  return [
    ...checkTestScope(plan, task, root),
    ...checkBuildFirst(task, root),
    ...checkAnchors(task, root),
    ...checkProtected(task, root),
    ...checkAllowReasons(task, root),
  ];
}

/** One line per plan-check finding: the rule id, then its message unchanged. */
export function formatPlanFindings(findings: PlanCheckFinding[]): string {
  return findings.map((f) => `[${f.rule}] ${f.message}`).join('\n');
}

// Older plans and fixtures may omit text fields; the check reads them as empty.
function withTextDefaults(task: MasterPlanTask): MasterPlanTask {
  return {
    ...task,
    description: task.description ?? '',
    targetFiles: task.targetFiles ?? [],
    verificationCommand: task.verificationCommand ?? '',
  };
}

// A spec file that does not exist yet is not refused here; validate --strict still reports it.
const MISSING_SPEC_FILE = /^specRef ".*": file \S+ not found$/;

function isEnforced(finding: PlanCheckFinding): boolean {
  return !(finding.rule === 'spec-anchor-missing' && MISSING_SPEC_FILE.test(finding.message));
}

/** The refusal text when the plan check rejects a task, or null when it passes. */
export function planCheckRefusal(plan: MasterPlan, task: MasterPlanTask, root: string): string | null {
  const findings = checkTask(plan, withTextDefaults(task), root).filter(isEnforced);
  if (!findings.length) return null;
  const head = `The plan check rejects task [${task.id}]:`;
  const hint = 'Fix the task first. A person at a terminal may pass --skip-plan-check.';
  return `${head}\n${formatPlanFindings(findings)}\n${hint}`;
}

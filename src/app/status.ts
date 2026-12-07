// Status use case: progress across milestones as data or plain lines. Never prints.
import fs from 'node:fs';
import pc from 'picocolors';
import { resolveState, statePath } from '../modules/state/index.js';
import type { MasterPlan } from '../modules/state/index.js';
import { countedTasks } from '../modules/plan/index.js';
import {
  loadTelemetry, formatTelemetrySummary, recomputeTelemetrySummary,
} from '../modules/insights/index.js';
import type { Scorecard } from '../modules/insights/index.js';

export interface StatusOptions {
  telemetry?: boolean;
  json?: boolean;
  full?: boolean;
}

export interface StyleSummary {
  commit: string | null;
  behind: number | null;
  stale: boolean;
  pending: string[];
}

export interface StatusRun {
  /** Lines for stderr, printed before `lines`. */
  errors: string[];
  lines: string[];
  failed: boolean;
}

type Telemetry = ReturnType<typeof loadTelemetry>;

function archivedKept(a: { taskCount: number; droppedTaskIds?: string[] }): number {
  return a.taskCount - (a.droppedTaskIds?.length ?? 0);
}

function milestoneJson(m: MasterPlan['milestones'][number], activeId: string) {
  if (m.archived) {
    return {
      id: m.id,
      name: m.name,
      status: m.status,
      taskCount: archivedKept(m.archived),
      completedCount: archivedKept(m.archived),
      archived: true,
      summary: m.archived.summary,
    };
  }
  if (m.id === activeId) return m;
  return {
    id: m.id,
    name: m.name,
    status: m.status,
    taskCount: countedTasks(m.tasks).length,
    completedCount: m.tasks.filter((t) => t.status === 'completed').length,
    droppedCount: m.tasks.length - countedTasks(m.tasks).length,
  };
}

function buildStatusJson(plan: MasterPlan, telemetry: Telemetry, full: boolean) {
  const base = {
    projectName: plan.projectName,
    overallStatus: plan.overallStatus,
    activeMilestoneId: plan.activeMilestoneId,
  };
  if (full) {
    return { ...base, milestones: plan.milestones, telemetry: telemetry.summary, tasksTelemetry: telemetry.tasks };
  }
  const milestones = plan.milestones.map((m) => milestoneJson(m, plan.activeMilestoneId));
  return { ...base, milestones, telemetry: telemetry.summary };
}

function styleLine(s: StyleSummary): string {
  const at = s.commit ? `scanned at ${s.commit.slice(0, 7)}` : 'scanned outside git';
  const behind = s.behind === null ? '' : `, ${s.behind} commits behind HEAD`;
  const n = s.pending.length;
  const pending = n ? `; ${n} pending decisions (nativ style decide <rule> --follow nativ|codebase)` : '';
  return `Code style: ${at}${behind}${pending}`;
}

const BADGES: Record<string, (s: string) => string> = {
  completed: (s) => pc.green(`✔ ${s}`),
  in_progress: (s) => pc.yellow(`▶ ${s}`),
  blocked: (s) => pc.red(`✖ ${s}`),
  dropped: (s) => pc.dim(`⊘ ${s}`),
};

interface Counts {
  total: number;
  completed: number;
  dropped: number;
}

function taskLines(m: MasterPlan['milestones'][number], counts: Counts, lines: string[]): void {
  lines.push(pc.bold(`\n🚩 Milestone [${m.id}]: ${m.name} (${m.status})`));
  for (const t of m.tasks) {
    if (t.status !== 'dropped') counts.total++;
    if (t.status === 'completed') counts.completed++;
    if (t.status === 'dropped') counts.dropped++;
    const badge = BADGES[t.status] ? BADGES[t.status](t.status) : pc.gray('○ pending');
    lines.push(`  ${badge} ${pc.bold(t.id)}: ${t.title}`);
    lines.push(pc.dim(`    Agent: [${t.assignedSubagent}] | Verify: \`${t.verificationCommand || 'none'}\``));
    if (t.notes) lines.push(pc.red(`    Note: ${t.notes}`));
  }
}

function milestoneLines(plan: MasterPlan, lines: string[]): Counts {
  const counts: Counts = { total: 0, completed: 0, dropped: 0 };
  for (const m of plan.milestones) {
    if (!m.archived) {
      taskLines(m, counts, lines);
      continue;
    }
    // Archived work still counts, so progress does not drop after archiving.
    const kept = archivedKept(m.archived);
    counts.total += kept;
    counts.completed += kept;
    const line = `🚩 Milestone [${m.id}]: ${m.name} (archived, ${m.archived.taskCount} tasks)`;
    lines.push(pc.bold(`\n${line}`) + pc.dim(` - ${m.archived.summary}`));
  }
  return counts;
}

function textLines(plan: MasterPlan, telemetry: Telemetry, options: StatusOptions, style: StyleSummary | null) {
  const lines = [pc.bold(pc.cyan(`\n📊 AI Agent Workflow Status: ${plan.projectName}`))];
  const overall = plan.overallStatus.toUpperCase();
  lines.push(pc.dim(`Overall Status: ${overall} | Active Milestone: ${plan.activeMilestoneId}`));
  const counts = milestoneLines(plan, lines);
  const pct = counts.total > 0 ? Math.round((counts.completed / counts.total) * 100) : 0;
  lines.push(pc.bold(pc.cyan(`\n📈 Completion: ${counts.completed}/${counts.total} tasks (${pct}%)`)));
  if (counts.dropped > 0) lines.push(pc.dim(`   ${counts.dropped} dropped (not counted)`));
  if (style) lines.push(pc.dim(styleLine(style)) + '\n');
  if (options.telemetry || telemetry.summary.totalTasksCompleted > 0) {
    // Re-derive the summary in memory so it reflects current rates even before the next write.
    recomputeTelemetrySummary(telemetry);
    lines.push(formatTelemetrySummary(telemetry, { completedTasks: counts.completed }) + '\n');
  } else {
    lines.push(pc.dim('\nTip: Run `nativ status --telemetry` for full token, duration, and cost metrics.\n'));
  }
  return lines;
}

/** Status of the project at root. The style summary comes from the caller (contracts part). */
export function projectStatus(
  root: string,
  options: StatusOptions,
  styleSummary: (root: string) => StyleSummary | null,
): StatusRun {
  const state = resolveState(root);
  const planPath = statePath(state, 'plan');
  if (!fs.existsSync(planPath)) {
    return {
      errors: [pc.red(`\n✖ No .ai/master_plan.json found in: ${root}`)],
      lines: [pc.yellow('Run `nativ init` first to scaffold the environment.\n')],
      failed: true,
    };
  }
  try {
    const plan: MasterPlan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
    const telemetry = loadTelemetry(statePath(state, 'telemetry'), plan.projectName);
    const style = styleSummary(root);
    if (options.json) {
      const json = { ...buildStatusJson(plan, telemetry, !!options.full), codeStyle: style };
      return { errors: [], lines: [JSON.stringify(json, null, 2)], failed: false };
    }
    return { errors: [], lines: textLines(plan, telemetry, options, style), failed: false };
  } catch (err: any) {
    const errors = [pc.red(`✖ Failed to read or parse .ai/master_plan.json: ${err.message}`)];
    return { errors, lines: [], failed: true };
  }
}

/** One summary line over all groups; null when no task has an attempt. */
export function scorecardLine(card: Scorecard): string | null {
  const groups = card.groups.filter((g) => g.firstTry.of > 0);
  if (groups.length === 0) return null;
  const sum = (pick: (g: Scorecard['groups'][number]) => number) =>
    groups.reduce((n, g) => n + pick(g), 0);
  const passed = sum((g) => g.firstTry.passed);
  const of = sum((g) => g.firstTry.of);
  const gate = sum((g) => g.gate);
  const violations = sum((g) => g.violations.tasksWithAny);
  const findings = sum((g) => g.findings.high + g.findings.medium + g.findings.low);
  return `Scorecard: first try ${passed} of ${of}, gate problems ${gate}, ` +
    `violations ${violations}, findings ${findings}`;
}

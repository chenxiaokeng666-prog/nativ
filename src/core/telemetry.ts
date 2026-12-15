import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { withFileLock } from './lock-manager.js';
import { MasterPlanTask } from '../scanner/types.js';
import { findModelPricing, loadModelPrices, type ModelPricing } from './prices.js';
import { redactSecrets, localSecretsToRedact } from './redact.js';
import { resolveState, statePath } from '../modules/state/index.js';

// The verification fields telemetry reads.
type VerificationResult = {
  success: boolean;
  exitCode: number;
  command: string;
  durationMs: number;
  skipped?: boolean;
  stdout?: string; // unread; kept so callers can pass full results
  stderr?: string;
};

export interface TokenEstimate {
  inputEstimated: number;
  outputEstimated: number;
  totalEstimated: number;
  /** Null when the model has no price. */
  costUsdEstimated: number | null;
}

export interface TaskTelemetryRecord {
  taskId: string;
  title: string;
  assignedSubagent: string;
  startedAt: string;
  completedAt?: string;
  durationMs: number;
  status: 'in_progress' | 'completed' | 'failed' | 'blocked';
  verification?: {
    command: string;
    durationMs: number;
    exitCode: number;
    skipped: boolean;
  };
  tokens?: TokenEstimate;
  /** Grounded usage reported by the Messages API across every native run of this task. */
  actualUsage?: ActualTokenUsage;
  /** The same usage split by model, so a task served by two models keeps both. */
  actualUsageByModel?: Record<string, ActualTokenUsage>;
  notes?: string;
}

/**
 * Token counts reported by the Messages API (`response.usage`), accumulated
 * across agent turns. `inputTokens` excludes cached tokens, matching the API.
 */
export interface ActualTokenUsage {
  model: string;
  turns: number;
  inputTokens: number;
  outputTokens: number;
  cacheCreationTokens: number;
  cacheReadTokens: number;
  /** Subset of `outputTokens` spent on internal reasoning (0 when not reported). */
  thinkingTokens: number;
  /** Null when the model has no price; never 0 for unknown. */
  costUsd: number | null;
}

export interface TelemetrySummary {
  totalTasksCompleted: number;
  totalDurationMs: number;
  estimatedTotalTokens: number;
  estimatedTotalCostUsd: number;
  /** Completed tasks whose estimate could not be priced; their cost is left out of the total. */
  unpricedEstimates?: number;
  verificationPassRate: number;
  totalVerificationsRun: number;
  totalVerificationsPassed: number;
  circuitBreakerTrips: number;
  /** Total role-enforcement violations recorded, including ones that aged out of `violations`. */
  roleViolations?: number;
  /** Grounded spend across all native runs, including failed ones (billing is billing). */
  actualSpendUsd?: number;
  /** Tasks whose actual usage could not be priced; their cost is left out of the spend. */
  unpricedRuns?: number;
  actualInputTokens?: number;
  actualOutputTokens?: number;
  cacheReadTokens?: number;
  cacheCreationTokens?: number;
  thinkingTokens?: number;
  /** cacheRead / (input + cacheRead + cacheCreation), in [0, 1]. */
  cacheHitRate?: number;
}

/** One write that left its role: an out-of-scope edit, a contract edit by a non-architect, or a secret file. */
export interface RoleViolationRecord {
  at: string;
  rule: 'protected_path' | 'secret_path' | 'out_of_scope' | 'role_scope' | 'web_leak'
    | 'worktree_escape'
    | 'helper_model'
    | 'claimed_file';
  /** `warn` was logged and allowed; `block` was denied. */
  mode: 'warn' | 'block';
  tool: string;
  /** Project-relative path with forward slashes. */
  path: string;
  taskIds: string[];
}

/** Oldest entries are dropped past this, so a chatty agent cannot grow telemetry.json without bound. */
export const MAX_ROLE_VIOLATIONS = 200;

export interface ProjectTelemetry {
  $schema?: string;
  version: string;
  projectName: string;
  lastUpdated: string;
  modelTierDefault: string | null;
  summary: TelemetrySummary;
  tasks: TaskTelemetryRecord[];
  violations?: RoleViolationRecord[];
}

export type { ModelPricing } from './prices.js';

/** Shipped price table (data/model-prices.json). */
export const MODEL_PRICING: Readonly<Record<string, ModelPricing>> = loadModelPrices();

/** True when the price file knows the model (exactly or as a dated / suffixed variant). */
export function isPricedModel(model: unknown): model is string {
  return typeof model === 'string' && findModelPricing(model) !== null;
}

/** Rates for savings math only: an unpriced model reads as zero rates, so it saves nothing. */
export function resolveModelPricing(model: string): ModelPricing {
  return findModelPricing(model) ?? { inputPerM: 0, outputPerM: 0, cacheWritePerM: 0, cacheReadPerM: 0 };
}

/** Cost of one usage slice, or null when the model has no price. */
export function priceUsageUsd(
  model: string,
  usage: Pick<ActualTokenUsage, 'inputTokens' | 'outputTokens' | 'cacheCreationTokens' | 'cacheReadTokens'>,
): number | null {
  if (!model) return null;
  const p = findModelPricing(model);
  if (!p) return null;
  const cost =
    (usage.inputTokens * p.inputPerM +
      usage.outputTokens * p.outputPerM +
      usage.cacheCreationTokens * p.cacheWritePerM +
      usage.cacheReadTokens * p.cacheReadPerM) /
    1_000_000;
  return Math.round(cost * 1_000_000) / 1_000_000;
}

/** Prices one usage slice with the model's input, output, cache-write and cache-read rates. */
export function computeActualCostUsd(
  model: string,
  usage: Pick<ActualTokenUsage, 'inputTokens' | 'outputTokens' | 'cacheCreationTokens' | 'cacheReadTokens'>,
): number | null {
  return priceUsageUsd(model, usage);
}

function addCost(a: number | null, b: number | null): number | null {
  if (a === null || b === null) return null;
  return Math.round((a + b) * 1_000_000) / 1_000_000;
}

export function emptyActualUsage(model: string | null): ActualTokenUsage {
  return {
    model: model ?? '',
    turns: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheCreationTokens: 0,
    cacheReadTokens: 0,
    thinkingTokens: 0,
    costUsd: 0,
  };
}

/** Sums two usage records; the result keeps `a.model` unless `a` is empty. */
export function mergeActualUsage(a: ActualTokenUsage, b: ActualTokenUsage): ActualTokenUsage {
  return {
    model: a.turns > 0 ? a.model : b.model,
    turns: a.turns + b.turns,
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheCreationTokens: a.cacheCreationTokens + b.cacheCreationTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    thinkingTokens: a.thinkingTokens + b.thinkingTokens,
    costUsd: addCost(a.costUsd, b.costUsd),
  };
}

export function cacheHitRate(usage: Pick<ActualTokenUsage, 'inputTokens' | 'cacheCreationTokens' | 'cacheReadTokens'>): number {
  const promptTokens = usage.inputTokens + usage.cacheCreationTokens + usage.cacheReadTokens;
  return promptTokens > 0 ? Math.round((usage.cacheReadTokens / promptTokens) * 10000) / 10000 : 0;
}

/** Prices estimated input/output tokens at a model's list rates. */
export function priceEstimate(model: string | null, inputEstimated: number, outputEstimated: number): number | null {
  if (!model) return null;
  const p = findModelPricing(model);
  if (!p) return null;
  const cost = (inputEstimated / 1_000_000) * p.inputPerM + (outputEstimated / 1_000_000) * p.outputPerM;
  return Math.round(cost * 10000) / 10000;
}

/**
 * Calculates estimated tokens and cost based on contract slice, target files, and diff heuristics.
 */
export function estimateTokens(targetDir: string, task: MasterPlanTask, model: string | null = null): TokenEstimate {
  let fileBytes = 0;
  if (Array.isArray(task.targetFiles)) {
    for (const relFile of task.targetFiles) {
      const fullPath = path.resolve(targetDir, relFile);
      if (fs.existsSync(fullPath)) {
        try {
          const stat = fs.statSync(fullPath);
          if (stat.isFile()) {
            fileBytes += stat.size;
          }
        } catch {
          // ignore unreadable files
        }
      }
    }
  }

  // Base prompt context (contracts + role guide + system prompt) ~ 3,500 tokens
  const baseContextTokens = 3500;
  const fileTokens = Math.round(fileBytes / 4);
  const inputEstimated = baseContextTokens + fileTokens;

  // Output estimation: diff or file modification approximation
  let outputEstimated = 350; // minimum baseline generation
  if (fileBytes > 0) {
    outputEstimated = Math.max(350, Math.round(fileBytes / 6));
  }

  return {
    inputEstimated,
    outputEstimated,
    totalEstimated: inputEstimated + outputEstimated,
    costUsdEstimated: model ? priceEstimate(model, inputEstimated, outputEstimated) : null,
  };
}

/**
 * Loads project telemetry from .ai/telemetry.json or returns a fresh initialized state.
 */
export function loadTelemetry(telemetryPath: string, projectName: string = 'project'): ProjectTelemetry {
  if (fs.existsSync(telemetryPath)) {
    try {
      const raw = fs.readFileSync(telemetryPath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.tasks)) {
        return parsed as ProjectTelemetry;
      }
    } catch {
      // Fall through to initial structure
    }
  }

  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    version: '1.0.0',
    projectName,
    lastUpdated: new Date().toISOString(),
    modelTierDefault: null,
    summary: {
      totalTasksCompleted: 0,
      totalDurationMs: 0,
      estimatedTotalTokens: 0,
      estimatedTotalCostUsd: 0,
      verificationPassRate: 1.0,
      totalVerificationsRun: 0,
      totalVerificationsPassed: 0,
      circuitBreakerTrips: 0,
    },
    tasks: [],
  };
}

/**
 * Atomically writes telemetry to disk with Windows EPERM resilience.
 */
export function saveTelemetry(telemetryPath: string, telemetry: ProjectTelemetry): boolean {
  telemetry.lastUpdated = new Date().toISOString();
  const dir = path.dirname(telemetryPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const tmpPath = `${telemetryPath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(telemetry, null, 2) + '\n', 'utf8');

    let renamed = false;
    for (let attempt = 0; attempt < 10; attempt++) {
      try {
        fs.renameSync(tmpPath, telemetryPath);
        renamed = true;
        break;
      } catch (err: any) {
        if (err.code === 'EPERM' || err.code === 'EBUSY') {
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
        } else {
          throw err;
        }
      }
    }

    if (!renamed) {
      fs.copyFileSync(tmpPath, telemetryPath);
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // Best effort
      }
    }

    return true;
  } catch {
    fs.rmSync(tmpPath, { force: true });
    return false;
  }
}

/** Loads the telemetry of the project at root. */
export function loadProjectTelemetry(root: string, projectName: string = 'project'): ProjectTelemetry {
  return loadTelemetry(statePath(resolveState(root), 'telemetry'), projectName);
}

/** Saves the telemetry of the project at root. */
export function saveProjectTelemetry(root: string, telemetry: ProjectTelemetry): boolean {
  return saveTelemetry(statePath(resolveState(root), 'telemetry'), telemetry);
}

/**
 * Recomputes aggregate summary metrics across all recorded tasks.
 */
export function recomputeTelemetrySummary(telemetry: ProjectTelemetry): void {
  const completedTasks = telemetry.tasks.filter((t) => t.status === 'completed');
  telemetry.summary.totalTasksCompleted = completedTasks.length;

  let totalDuration = 0;
  let totalTokens = 0;
  let totalCost = 0;
  let unpricedEstimates = 0;

  for (const t of completedTasks) {
    totalDuration += t.durationMs || 0;
    if (t.tokens) {
      // Token estimates are kept as recorded; only the rate is current, so older records are re-priced.
      t.tokens.costUsdEstimated = priceEstimate(telemetry.modelTierDefault, t.tokens.inputEstimated || 0, t.tokens.outputEstimated || 0);
      totalTokens += t.tokens.totalEstimated || 0;
      if (t.tokens.costUsdEstimated === null) unpricedEstimates++;
      else totalCost += t.tokens.costUsdEstimated;
    }
  }

  telemetry.summary.totalDurationMs = totalDuration;
  telemetry.summary.estimatedTotalTokens = totalTokens;
  telemetry.summary.estimatedTotalCostUsd = Math.round(totalCost * 10000) / 10000;
  telemetry.summary.unpricedEstimates = unpricedEstimates;

  let actual = emptyActualUsage(telemetry.modelTierDefault);
  let spend = 0;
  let unpricedRuns = 0;
  for (const t of telemetry.tasks) {
    if (!t.actualUsage) continue;
    actual = mergeActualUsage(actual, t.actualUsage);
    if (t.actualUsage.costUsd === null) unpricedRuns++;
    else spend += t.actualUsage.costUsd;
  }
  telemetry.summary.actualSpendUsd = Math.round(spend * 10000) / 10000;
  telemetry.summary.unpricedRuns = unpricedRuns;
  telemetry.summary.actualInputTokens = actual.inputTokens;
  telemetry.summary.actualOutputTokens = actual.outputTokens;
  telemetry.summary.cacheReadTokens = actual.cacheReadTokens;
  telemetry.summary.cacheCreationTokens = actual.cacheCreationTokens;
  telemetry.summary.thinkingTokens = actual.thinkingTokens;
  telemetry.summary.cacheHitRate = cacheHitRate(actual);

  if (telemetry.summary.totalVerificationsRun > 0) {
    telemetry.summary.verificationPassRate =
      Math.round((telemetry.summary.totalVerificationsPassed / telemetry.summary.totalVerificationsRun) * 100) / 100;
  } else {
    telemetry.summary.verificationPassRate = 1.0;
  }
}

/**
 * Records the start of an agent task in .ai/telemetry.json.
 */
export async function recordTaskStart(
  targetDir: string,
  task: MasterPlanTask
): Promise<void> {
  const telemetryPath = statePath(resolveState(targetDir), 'telemetry');
  await withFileLock(telemetryPath, () => {
    const telemetry = loadTelemetry(telemetryPath, path.basename(targetDir));
    const existing = telemetry.tasks.find((t) => t.taskId === task.id);
    if (existing) {
      existing.startedAt = new Date().toISOString();
      existing.status = 'in_progress';
    } else {
      telemetry.tasks.push({
        taskId: task.id,
        title: task.title,
        assignedSubagent: task.assignedSubagent,
        startedAt: new Date().toISOString(),
        durationMs: 0,
        status: 'in_progress',
        notes: maskText(targetDir, task.notes || ''),
      });
    }
    saveTelemetry(telemetryPath, telemetry);
  });
}

/**
 * Records completion of an agent task, tracking duration, verification results, tokens, and cost.
 */
export async function recordTaskComplete(
  targetDir: string,
  task: MasterPlanTask,
  verificationResult?: VerificationResult | null,
  notes?: string
): Promise<TaskTelemetryRecord | null> {
  const telemetryPath = statePath(resolveState(targetDir), 'telemetry');
  return withFileLock(telemetryPath, () => {
    const telemetry = loadTelemetry(telemetryPath, path.basename(targetDir));
    let record = telemetry.tasks.find((t) => t.taskId === task.id);
    const now = new Date();
    const completedAt = now.toISOString();

    if (!record) {
      record = {
        taskId: task.id,
        title: task.title,
        assignedSubagent: task.assignedSubagent,
        startedAt: completedAt,
        durationMs: 0,
        status: 'completed',
      };
      telemetry.tasks.push(record);
    }

    const startTime = new Date(record.startedAt || completedAt).getTime();
    record.completedAt = completedAt;
    record.durationMs = Math.max(0, now.getTime() - startTime);
    record.status = 'completed';
    if (notes) record.notes = maskText(targetDir, notes);

    if (verificationResult) {
      record.verification = {
        command: verificationResult.command,
        durationMs: verificationResult.durationMs,
        exitCode: verificationResult.exitCode,
        skipped: verificationResult.skipped === true,
      };

      if (!verificationResult.skipped) {
        telemetry.summary.totalVerificationsRun++;
        if (verificationResult.success) {
          telemetry.summary.totalVerificationsPassed++;
        }
      }
    }

    record.tokens = estimateTokens(targetDir, task, telemetry.modelTierDefault);
    recomputeTelemetrySummary(telemetry);

    saveTelemetry(telemetryPath, telemetry);
    return record;
  });
}

/** Counts a failed verification run, so the pass rate moves on failures too. */
export async function recordVerificationFailure(targetDir: string): Promise<void> {
  const telemetryPath = statePath(resolveState(targetDir), 'telemetry');
  await withFileLock(telemetryPath, () => {
    const telemetry = loadTelemetry(telemetryPath, path.basename(targetDir));
    telemetry.summary.totalVerificationsRun++;
    recomputeTelemetrySummary(telemetry);
    saveTelemetry(telemetryPath, telemetry);
  });
}

/**
 * Folds one native run's API-reported usage into the task's grounded telemetry.
 * Creates the task record when the run was dispatched without `nativ task start`.
 */
export async function recordRunnerUsage(
  targetDir: string,
  task: Pick<MasterPlanTask, 'id' | 'title' | 'assignedSubagent'>,
  usage: ActualTokenUsage,
): Promise<TaskTelemetryRecord> {
  const telemetryPath = statePath(resolveState(targetDir), 'telemetry');
  return withFileLock(telemetryPath, () => {
    const telemetry = loadTelemetry(telemetryPath, path.basename(targetDir));
    let record = telemetry.tasks.find((t) => t.taskId === task.id);
    if (!record) {
      record = {
        taskId: task.id,
        title: task.title,
        assignedSubagent: task.assignedSubagent,
        startedAt: new Date().toISOString(),
        durationMs: 0,
        status: 'in_progress',
      };
      telemetry.tasks.push(record);
    }
    record.actualUsage = record.actualUsage ? mergeActualUsage(record.actualUsage, usage) : { ...usage };
    const byModel = record.actualUsageByModel ?? {};
    byModel[usage.model] = mergeActualUsage(byModel[usage.model] ?? emptyActualUsage(usage.model), usage);
    record.actualUsageByModel = byModel;
    recomputeTelemetrySummary(telemetry);
    saveTelemetry(telemetryPath, telemetry);
    return record;
  });
}

/**
 * Logs a role-enforcement violation to .ai/telemetry.json. Best effort: it never throws, because the
 * hook that calls it must not fail an agent's tool call over bookkeeping.
 */
export async function recordRoleViolation(targetDir: string, violation: Omit<RoleViolationRecord, 'at'>): Promise<void> {
  try {
    const telemetryPath = statePath(resolveState(targetDir), 'telemetry');
    await withFileLock(telemetryPath, () => {
      const telemetry = loadTelemetry(telemetryPath, path.basename(targetDir));
      const violations = telemetry.violations ?? [];
      violations.push({
        at: new Date().toISOString(),
        ...violation,
        path: maskText(targetDir, violation.path),
      });
      telemetry.violations = violations.slice(-MAX_ROLE_VIOLATIONS);
      telemetry.summary.roleViolations = (telemetry.summary.roleViolations ?? 0) + 1;
      saveTelemetry(telemetryPath, telemetry);
    });
  } catch {
    // Bookkeeping only.
  }
}

/**
 * Increments circuit breaker trips counter in telemetry.
 */
export async function recordCircuitBreakerTrip(targetDir: string, taskId: string): Promise<void> {
  const telemetryPath = statePath(resolveState(targetDir), 'telemetry');
  await withFileLock(telemetryPath, () => {
    const telemetry = loadTelemetry(telemetryPath, path.basename(targetDir));
    telemetry.summary.circuitBreakerTrips++;
    const record = telemetry.tasks.find((t) => t.taskId === taskId);
    if (record) {
      record.status = 'blocked';
    }
    saveTelemetry(telemetryPath, telemetry);
  });
}

/**
 * Returns formatted telemetry dashboard summary lines for CLI display.
 */
export function formatTelemetrySummary(telemetry: ProjectTelemetry, plan?: { completedTasks: number }): string {
  const { summary } = telemetry;
  const minutes = (summary.totalDurationMs / 60000).toFixed(1);
  const passPct = Math.round(summary.verificationPassRate * 100);
  // Tasks completed before telemetry existed (or with --no-verify from older builds) have no record.
  const untracked = plan ? Math.max(0, plan.completedTasks - summary.totalTasksCompleted) : 0;

  const lines = [
    pc.bold(pc.cyan('\n⚡ Execution & Cost Telemetry')),
    pc.dim('  Model Tier Benchmark: ') + pc.white(telemetry.modelTierDefault ?? 'not set'),
    pc.dim('  Tasks Completed:      ') +
      pc.green(`${summary.totalTasksCompleted}`) +
      (untracked ? pc.dim(` measured (+${untracked} completed without telemetry)`) : ''),
    pc.dim('  Total Time Active:    ') + pc.white(`${minutes} min (${summary.totalDurationMs}ms)`),
    pc.dim('  Estimated Tokens:     ') + pc.yellow(`${summary.estimatedTotalTokens.toLocaleString()}`),
    pc.dim('  Estimated Cost:       ') + pc.green(`$${summary.estimatedTotalCostUsd.toFixed(4)} USD`),
    ...(summary.actualSpendUsd
      ? [
          pc.dim('  Actual Spend:         ') +
            pc.green(`$${summary.actualSpendUsd.toFixed(4)} USD`) +
            pc.dim(` (cache hit ${Math.round((summary.cacheHitRate ?? 0) * 100)}%)`),
        ]
      : []),
    pc.dim('  Verification Pass:    ') +
      (passPct >= 80 ? pc.green(`${passPct}%`) : pc.red(`${passPct}%`)) +
      pc.dim(` (${summary.totalVerificationsPassed}/${summary.totalVerificationsRun} runs)`),
    pc.dim('  Circuit Breaker Trips:') +
      (summary.circuitBreakerTrips > 0 ? pc.red(` ${summary.circuitBreakerTrips}`) : pc.dim(' 0')),
  ];
  return lines.join('\n');
}

// Free text is masked before it is saved; a failed lookup throws rather than saving it raw.
function maskText(targetDir: string, text: string): string {
  return redactSecrets(text, localSecretsToRedact(targetDir));
}

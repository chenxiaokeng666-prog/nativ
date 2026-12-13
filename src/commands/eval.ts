import path from 'node:path';
import pc from 'picocolors';
import { loadPlan, resolveMainRoot } from '../modules/state/index.js';
import { planStore } from '../modules/plan/index.js';
import { completeWithChain } from '../modules/execution/index.js';
import { resolveRole } from '../modules/settings/index.js';
import {
  addRating, loadRatings, loadJudgements, calibration, runJudge,
  inSample, DEFAULT_SAMPLE_RATE,
} from '../modules/governance/index.js';
import type { JudgeDeps, JudgeTask } from '../modules/governance/index.js';

export interface EvalRateOptions {
  note?: string;
  interactive?: boolean;
}

function fail(message: string): void {
  console.error(pc.red(`✖ ${message}`));
  process.exitCode = 1;
}

const isInteractive = (): boolean => Boolean(process.stdin.isTTY && process.stdout.isTTY);

function summary(root: string): string {
  const cal = calibration(loadRatings(root), loadJudgements(root));
  if (!cal.calibrated) return 'judge uncalibrated: fewer than 10 human ratings';
  const diff = cal.meanAbsDiff === null ? 'n/a' : cal.meanAbsDiff.toFixed(2);
  const corr = cal.rankCorrelation === null ? 'n/a' : cal.rankCorrelation.toFixed(2);
  return `judge agreement: mean difference ${diff}, rank correlation ${corr} (${cal.pairs} pairs)`;
}

export async function runEvalRate(
  taskId: string, scoreArg: string, targetDirArg?: string, options: EvalRateOptions = {},
) {
  const interactive = options.interactive ?? isInteractive();
  if (!interactive) return fail('Ratings are human only: run this in a terminal yourself');
  const root = resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
  try {
    addRating(root, taskId, Number(scoreArg), options.note);
  } catch (err) {
    return fail((err as Error).message);
  }
  console.log(pc.green(`✔ Rated ${taskId} ${scoreArg}/5`));
  console.log(pc.dim(summary(root)));
}

export interface EvalJudgeOptions { rate?: string }

function doneTasks(root: string): JudgeTask[] {
  const plan = loadPlan(planStore.planStorePath(root));
  if (!plan) throw new Error('No master plan found; run nativ init first.');
  return plan.milestones.flatMap((m) => m.tasks)
    .filter((t) => t.status === 'completed')
    .map((t) => ({
      id: t.id, title: t.title, description: t.description, targetFiles: t.targetFiles,
      assignedSubagent: t.assignedSubagent,
    }));
}

function defaultJudgeDeps(root: string): JudgeDeps {
  return {
    resolve: (role) => {
      const r = resolveRole(root, role);
      return { provider: r.provider, model: r.model };
    },
    complete: completeWithChain,
  };
}

/** Judges a sample of finished tasks with a different model and says what was measured. */
export async function runEvalJudge(
  targetDirArg?: string, options: EvalJudgeOptions = {}, deps?: JudgeDeps,
) {
  const root = resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
  const rate = Number(options.rate ?? DEFAULT_SAMPLE_RATE);
  if (!(rate >= 0 && rate <= 1)) return fail('--rate must be a fraction from 0 to 1');
  try {
    const tasks = doneTasks(root);
    const all = await runJudge(root, tasks, deps ?? defaultJudgeDeps(root), rate);
    const judged = all.filter((j) => j.status === 'judged').length;
    console.log(`Judged ${judged} tasks, ${all.length - judged} not measured`);
    const done = new Set(all.map((j) => j.taskId));
    if (tasks.some((t) => inSample(t.id, rate) && !done.has(t.id))) {
      console.log('Stopped early: a usage limit or missing login ended the run; run it again later.');
    }
  } catch (err) {
    return fail((err as Error).message);
  }
}

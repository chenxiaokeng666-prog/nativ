import path from 'node:path';
import pc from 'picocolors';
import { resolveMainRoot } from '../modules/state/index.js';
import {
  addRating, loadRatings, loadJudgements, calibration,
} from '../modules/governance/index.js';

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

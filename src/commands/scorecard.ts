import path from 'node:path';
import pc from 'picocolors';
import { resolveMainRoot } from '../modules/state/index.js';
import { buildScorecard, type ScorecardOptions, type ScorecardResult } from '../modules/app/index.js';
import { renderScorecard, renderTaskScore } from './scorecard-render.js';

function fail(message: string): void {
  console.error(pc.red(`✖ ${message}`));
  process.exitCode = 1;
}

export { buildScorecard };
export type { ScorecardOptions, ScorecardResult };

/** `nativ scorecard`: first try, scope, cost and quality per role and model. */
export function runScorecard(targetDirArg?: string, options: ScorecardOptions = {}): void {
  const root = resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
  const result = buildScorecard(root, options);
  if ('error' in result) return fail(result.error);
  if (options.json) {
    console.log(JSON.stringify('task' in result ? result.task : result.scorecard, null, 2));
    return;
  }
  console.log('task' in result ? renderTaskScore(result.task) : renderScorecard(result.scorecard));
}

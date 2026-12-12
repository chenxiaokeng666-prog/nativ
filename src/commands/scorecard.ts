import path from 'node:path';
import pc from 'picocolors';
import { pmDigestSection } from '../modules/governance/index.js';
import { resolveMainRoot } from '../modules/state/index.js';
import { buildScorecard, type ScorecardOptions, type ScorecardResult } from '../modules/app/index.js';
import { loadLearnings } from '../modules/learning/index.js';
import { lessonEffectRows, renderLessonEffect } from '../modules/insights/index.js';
import { renderScorecard, renderTaskScore } from './scorecard-render.js';

function fail(message: string): void {
  console.error(pc.red(`✖ ${message}`));
  process.exitCode = 1;
}

export { buildScorecard };
export type { ScorecardOptions, ScorecardResult };

/** The PM section: approval rate, flags and score from the PM's digest decisions. */
export function pmScorecardText(root: string): string {
  return `PM score\n${pmDigestSection(root)}`;
}

/** Lesson effect section from the stored delivery records. */
export function lessonEffectText(root: string): string {
  return renderLessonEffect(lessonEffectRows(loadLearnings(root).learnings));
}

/** `nativ scorecard`: first try, scope, cost and quality per role and model. */
export function runScorecard(
  targetDirArg?: string, options: ScorecardOptions & { pm?: boolean } = {},
): void {
  const root = resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
  if (options.pm) {
    console.log(pmScorecardText(root));
    return;
  }
  const result = buildScorecard(root, options);
  if ('error' in result) return fail(result.error);
  if (options.json) {
    console.log(JSON.stringify('task' in result ? result.task : result.scorecard, null, 2));
    return;
  }
  if ('task' in result) return console.log(renderTaskScore(result.task));
  console.log(renderScorecard(result.scorecard));
  console.log(`\n${lessonEffectText(root)}`);
}

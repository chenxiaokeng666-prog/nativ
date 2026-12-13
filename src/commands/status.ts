import path from 'node:path';
import { projectStatus } from '../modules/app/index.js';
import type { StatusOptions } from '../modules/app/index.js';
import { styleSummary } from '../tools/validate.js';

export { scorecardLine } from '../modules/app/index.js';
export type { StatusOptions } from '../modules/app/index.js';

export async function runStatus(targetDirArg?: string, options: StatusOptions = {}) {
  const root = path.resolve(targetDirArg || process.cwd());
  const run = projectStatus(root, options, styleSummary);
  for (const line of run.errors) console.error(line);
  if (run.lines.length) console.log(run.lines.join('\n'));
  if (run.failed) process.exitCode = 1;
}

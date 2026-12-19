import path from 'node:path';
import { projectStatus } from '../modules/app/index.js';
import type { StatusOptions } from '../modules/app/index.js';
import { delegationLine } from '../modules/setup/index.js';
import { styleSummary } from '../tools/validate.js';

export { scorecardLine } from '../modules/app/index.js';
export type { StatusOptions } from '../modules/app/index.js';

export async function runStatus(targetDirArg?: string, options: StatusOptions = {}) {
  const root = path.resolve(targetDirArg || process.cwd());
  const run = projectStatus(root, options, styleSummary);
  for (const line of run.errors) console.error(line);
  const lines = [...run.lines];
  const delegation = options.json ? null : delegationLine(root);
  if (delegation) lines.push(delegation);
  if (lines.length) console.log(lines.join('\n'));
  if (run.failed) process.exitCode = 1;
}

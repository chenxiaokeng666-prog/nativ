import { initProject } from '../tools/init.js';
import type { InitOptions } from '../tools/init.js';

export { mixedTraits, setupResultLines } from '../tools/init.js';

export async function runInit(targetDirArg?: string, options: InitOptions = {}) {
  const run = initProject(targetDirArg, options);
  for (const line of run.errors) console.error(line);
  if (run.lines.length) console.log(run.lines.join('\n'));
  if (run.failed) process.exitCode = 1;
}

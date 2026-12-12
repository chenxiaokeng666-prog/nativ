import { runTaskAdd } from './task-add.js';
import { runTaskStart } from './task-lifecycle.js';
import { getPlanPath } from './task-common.js';

export interface TaskQuickOptions {
  files?: string;
  check?: string;
  agent?: string;
  json?: boolean;
}

// Static until the check packs land; then this prints the detected suggestions.
const CHECK_HINT = [
  'Pass the command that proves the change with --check, for example:',
  '  --check "npx tsc --noEmit"   (type check)',
  '  --check "npm test"           (test suite)',
  '  --check "npm run build"      (build smoke)',
].join('\n');

function refuse(message: string, extra = ''): null {
  console.error(`task quick: ${message}${extra ? `\n${extra}` : ''}`);
  process.exitCode = 1;
  return null;
}

/** Adds a fast-path task with its scope and check, then claims it in one step. */
export async function runTaskQuick(goal: string, targetDirArg?: string, options: TaskQuickOptions = {}) {
  if (!goal?.trim()) return refuse('a goal is required.');
  if (!options.files?.trim()) return refuse('--files is required and must not be empty.');
  if (!options.check?.trim()) return refuse('--check is required and must not be empty.', CHECK_HINT);
  const { targetDir } = getPlanPath(targetDirArg);
  const added = await runTaskAdd(goal.trim(), targetDir, {
    files: options.files,
    verify: options.check,
    agent: options.agent,
    fastPath: true,
    origin: 'quick',
    json: options.json,
  });
  if (!added) return null;
  await runTaskStart(added.task.id, targetDir);
  return added;
}

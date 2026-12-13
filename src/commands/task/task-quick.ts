import { runTaskAdd, packSuggestions, splitFiles, formatSuggestions } from './task-add.js';
import { runTaskStart } from './task-lifecycle.js';
import { getPlanPath } from './task-common.js';

export interface TaskQuickOptions {
  files?: string;
  check?: string;
  agent?: string;
  json?: boolean;
}

// Used when no pack matches the project.
const CHECK_HINT = [
  'Pass the command that proves the change with --check, for example:',
  '  --check "npx tsc --noEmit"   (type check)',
  '  --check "npm test"           (test suite)',
  '  --check "npm run build"      (build smoke)',
].join('\n');

function checkHint(root: string, files: string): string {
  const lines = formatSuggestions(packSuggestions(root, splitFiles(files)));
  if (lines.length === 0) return CHECK_HINT;
  const asCheck = lines.map((l) => l.replace('--verify', '--check'));
  return ['Pass the command that proves the change with --check. Suggested:', ...asCheck].join('\n');
}

function refuse(message: string, extra = ''): null {
  console.error(`task quick: ${message}${extra ? `\n${extra}` : ''}`);
  process.exitCode = 1;
  return null;
}

/** Adds a fast-path task with its scope and check, then claims it in one step. */
export async function runTaskQuick(goal: string, targetDirArg?: string, options: TaskQuickOptions = {}) {
  if (!goal?.trim()) return refuse('a goal is required.');
  if (!options.files?.trim()) return refuse('--files is required and must not be empty.');
  const { targetDir } = getPlanPath(targetDirArg);
  if (!options.check?.trim()) {
    return refuse('--check is required and must not be empty.', checkHint(targetDir, options.files));
  }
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

import { resolveState, statePath } from '../modules/state/index.js';
import fs from 'node:fs';
import path from 'node:path';

export const STOP_MAX_AGE_MS = 2 * 60 * 60 * 1000;
const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash', 'PowerShell']);

export interface StopFlag {
  v: 1;
  at: string;
  taskId?: string;
  /** An owner pause after the step: chat sessions stop at their next tool. */
  afterStep?: boolean;
}

export function stopFilePath(root: string): string {
  return statePath(resolveState(root), 'stop');
}

export function setStopFlag(
  root: string, taskId?: string, now = new Date(), afterStep = false,
): StopFlag {
  const flag: StopFlag = {
    v: 1, at: now.toISOString(), ...(taskId ? { taskId } : {}), ...(afterStep ? { afterStep } : {}),
  };
  fs.mkdirSync(path.dirname(stopFilePath(root)), { recursive: true });
  fs.writeFileSync(stopFilePath(root), JSON.stringify(flag, null, 2) + '\n');
  return flag;
}

export function clearStopFlag(root: string): boolean {
  if (!fs.existsSync(stopFilePath(root))) return false;
  fs.rmSync(stopFilePath(root), { force: true });
  return true;
}

/** The flag when it is fresh; null when absent, unreadable or expired. */
export function readFreshStopFlag(root: string, now = Date.now()): StopFlag | null {
  let raw: string;
  try {
    raw = fs.readFileSync(stopFilePath(root), 'utf8');
  } catch {
    return null;
  }
  try {
    const flag = JSON.parse(raw) as StopFlag;
    const age = now - Date.parse(flag.at);
    if (!Number.isFinite(age) || age < 0 || age >= STOP_MAX_AGE_MS) return null;
    return flag;
  } catch {
    return null;
  }
}

/** True when this tool call must be denied. Runner children never are. */
export function stopDenies(
  root: string,
  tool: string,
  laneTaskIds: string[],
  env: NodeJS.ProcessEnv = process.env,
): StopFlag | null {
  if (env.NATIV_RUN_ID || !WRITE_TOOLS.has(tool)) return null;
  const flag = readFreshStopFlag(root);
  if (!flag) return null;
  if (flag.taskId && !laneTaskIds.includes(flag.taskId)) return null;
  return flag;
}

export const PAUSE_STEP_MESSAGE =
  'The owner paused all agents after this step. Stop here and say what you were doing.';

/** The deny text for a flag: the pause wording for an after-step pause. */
export function denyMessage(flag: StopFlag, taskId?: string): string {
  return flag.afterStep ? PAUSE_STEP_MESSAGE : stopMessage(taskId);
}

export function stopMessage(taskId?: string): string {
  const id = taskId ?? '<id>';
  return (
    'The owner asked agents to stop. Block your task with nativ task block ' +
    `${id} --reason "Stopped by the owner" and report.`
  );
}

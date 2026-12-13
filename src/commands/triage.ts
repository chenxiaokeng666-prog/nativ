import {
  runTriage as runTriageWith,
  type RunTriageOptions,
  type TriageRunResult,
  type TriageUi,
} from '../modules/execution/index.js';
import { askChoice, askDecision, createLineReader, printEvaluation } from './triage/triage-ui.js';

export * from './triage/triage-store.js';
export type { RunTriageOptions, TriageRunResult };

const ui: TriageUi = { askChoice, askDecision, createLineReader, printEvaluation };

export function runTriage(
  escalationIdArg?: string,
  targetDirArg?: string,
  options: RunTriageOptions = {},
): Promise<TriageRunResult[]> {
  return runTriageWith(escalationIdArg, targetDirArg, options, ui);
}

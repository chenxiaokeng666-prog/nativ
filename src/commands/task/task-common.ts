import path from 'node:path';
import type {
  TaskComplexity, MasterPlan, MasterPlanTask, MasterPlanMilestone,
} from '../../scanner/types.js';
import { resolveState, statePath } from '../../modules/state/index.js';
export { stateRel, getRoleGuide, getRecommendedContractSlice } from '../../modules/state/index.js';
export { formatPlanFindings, planCheckRefusal } from '../../core/plan-check.js';

export function getPlanPath(targetDirArg?: string): { targetDir: string; planPath: string } {
  const targetDir = path.resolve(targetDirArg || process.cwd());
  const planPath = statePath(resolveState(targetDir), 'plan');
  return { targetDir, planPath };
}

export interface TaskUnlockOptions {
  /** Why scope enforcement is being lifted; kept in .nativ/unlocks.json. */
  reason?: string;
  /** Re-locks the task instead. */
  revoke?: boolean;
}

export interface TaskCompleteOptions {
  notes?: string;
  skipVerify?: boolean;
  timeout?: number;
  /** Return the check job id at once instead of waiting. */
  noWait?: boolean;
}

export interface TaskAddOptions {
  /** Change kind for release notes: breaking, feature, fix or internal. */
  change?: string;
  /** Milestone ID or name; defaults to the active milestone (or the fast-path milestone with fastPath). */
  milestone?: string;
  /** Assigned sub-agent (default backend). */
  agent?: string;
  /** Verification command run by the `task complete` gatekeeper. */
  verify?: string;
  /** Target files, comma-separated or as an array. */
  files?: string | string[];
  description?: string;
  fastPath?: boolean;
  /** Set only by task quick. */
  origin?: 'quick';
  /** Dependency task IDs, comma-separated or as an array. */
  deps?: string | string[];
  notes?: string;
  /** Spec refs, comma-separated or as an array. */
  specRefs?: string | string[];
  /** Skill names, comma-separated or as an array. */
  skills?: string | string[];
  /** simple | standard | complex. */
  complexity?: string;
  /** unit | integration | static-config | docs | probe | manual. */
  kind?: string;
  /** "Done when" lines: an array, or one string with "|" separators. */
  accept?: string | string[];
  /** Create the next milestone with this name and add the task to it. */
  newMilestone?: string;
  /** With newMilestone, allow it while a planned milestone is still open (CLI only). */
  force?: boolean;
  json?: boolean;
  /** Person-only override: add the task even when the plan check rejects it. */
  skipPlanCheck?: boolean;
}

export interface TaskAddResult {
  task: MasterPlanTask;
  milestoneId: string;
  milestoneName: string;
  createdMilestone: boolean;
  reopenedMilestone: boolean;
}

export interface ProposePatchOptions {
  taskId: string;
  target: 'db_schema' | 'api_contracts';
  operation: 'ADD' | 'ALTER' | 'DROP' | 'RENAME';
  path: string;
  value?: any;
  reason: string;
  baseHash?: string;
  json?: boolean;
}

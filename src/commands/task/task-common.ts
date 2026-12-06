import path from 'node:path';
import type {
  SubagentType, TaskComplexity, MasterPlan, MasterPlanTask, MasterPlanMilestone,
} from '../../scanner/types.js';
import { resolveState, statePath, type StateName } from '../../modules/state/index.js';
import { checkTask, type PlanCheckFinding } from '../../core/plan-check.js';

// Project-relative state path with forward slashes, for prompts and messages.
export function stateRel(name: StateName, root?: string): string {
  const loc = resolveState(root);
  return path.relative(loc.projectRoot, statePath(loc, name)).split(path.sep).join('/');
}

export function getPlanPath(targetDirArg?: string): { targetDir: string; planPath: string } {
  const targetDir = path.resolve(targetDirArg || process.cwd());
  const planPath = statePath(resolveState(targetDir), 'plan');
  return { targetDir, planPath };
}

export function getRoleGuide(assignedSubagent: SubagentType): string {
  const normalized = assignedSubagent
    .replace(/-agent$/, '')
    .replace(/^qa$/, 'qa-tester');

  const fileMap: Record<string, string> = {
    backend: 'backend.md',
    frontend: 'frontend.md',
    database: 'database.md',
    'qa-tester': 'qa-tester.md',
    'flutter-developer': 'flutter-developer.md',
    'devops-agent': 'devops-agent.md',
    'security-auditor': 'security-auditor.md',
    'db-migration': 'db-migration.md',
    documenter: 'documenter.md',
  };

  const filename = fileMap[assignedSubagent] || fileMap[normalized] || `${normalized}.md`;
  return `${stateRel('subagentsDir')}/${filename}`;
}

export function getRecommendedContractSlice(assignedSubagent: SubagentType): string {
  const sub = assignedSubagent.toLowerCase();
  if (sub.includes('frontend') || sub.includes('flutter')) {
    return '.ai/ui_specs.md + .ai/api_contracts.json';
  }
  if (sub.includes('backend')) {
    return '.ai/api_contracts.json + .ai/db_schema.json';
  }
  if (sub.includes('database') || sub.includes('db-migration')) {
    return stateRel('dbSchema');
  }
  if (sub.includes('devops')) {
    return stateRel('context');
  }
  if (sub.includes('security')) {
    return 'targetFiles + dependency manifests + .ai/context.md';
  }
  if (sub.includes('qa')) {
    return 'targetFiles + .ai/api_contracts.json';
  }
  if (sub.includes('documenter')) {
    return "the milestone's tasks (`nativ task show`) and the docs in your target files";
  }
  return stateRel('context');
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
}

export interface TaskAddOptions {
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
  /** Dependency task IDs, comma-separated or as an array. */
  deps?: string | string[];
  notes?: string;
  /** Spec refs, comma-separated or as an array. */
  specRefs?: string | string[];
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

/** One line per plan-check finding: the rule id, then its message unchanged. */
export function formatPlanFindings(findings: PlanCheckFinding[]): string {
  return findings.map((f) => `[${f.rule}] ${f.message}`).join('\n');
}

// Older plans and fixtures may omit text fields; the check reads them as empty.
function withTextDefaults(task: MasterPlanTask): MasterPlanTask {
  return {
    ...task,
    description: task.description ?? '',
    targetFiles: task.targetFiles ?? [],
    verificationCommand: task.verificationCommand ?? '',
  };
}

// A spec file that does not exist yet is not refused here; validate --strict still reports it.
const MISSING_SPEC_FILE = /^specRef ".*": file \S+ not found$/;

function isEnforced(finding: PlanCheckFinding): boolean {
  return !(finding.rule === 'spec-anchor-missing' && MISSING_SPEC_FILE.test(finding.message));
}

/** The refusal text when the plan check rejects a task, or null when it passes. */
export function planCheckRefusal(plan: MasterPlan, task: MasterPlanTask, root: string): string | null {
  const findings = checkTask(plan, withTextDefaults(task), root).filter(isEnforced);
  if (!findings.length) return null;
  const head = `The plan check rejects task [${task.id}]:`;
  const hint = 'Fix the task first. A person at a terminal may pass --skip-plan-check.';
  return `${head}\n${formatPlanFindings(findings)}\n${hint}`;
}

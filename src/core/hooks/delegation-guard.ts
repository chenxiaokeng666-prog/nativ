import { planStore } from '../../modules/plan/index.js';
import { ROLE_TABLE } from '../../modules/state/index.js';
import type { MasterPlan, MasterPlanTask } from '../../modules/state/index.js';

// Roles that take an id (task, milestone or escalation) instead of a task brief.
const ID_ROLES = ROLE_TABLE
  .filter((r) => r.kind === 'harness' && r.agentFile && r.id !== 'worker')
  .map((r) => r.id);
// Read-only helper types that may take free text; matched on the bare name.
const FREE_TEXT_TYPES = ['Explore', 'Plan', 'claude-code-guide', 'web-fetch', 'statusline-setup'];
const BRIEF = /^Implement (\S+)\.$/;
const ID_ONLY = /^[\w.-]*\d[\w.-]*$/;

export interface DelegationInput {
  toolInput: Record<string, unknown>;
  plan: MasterPlan | null;
  /** The run's own agent id, to tell its claim from another's. */
  agentId?: string;
  modelOf: (task: MasterPlanTask) => string | null;
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

function stateReason(task: MasterPlanTask, agentId?: string): string | null {
  if (task.status === 'pending') return null;
  const mine = !task.claimedBy || task.claimedBy === agentId;
  if (task.status === 'in_progress' && mine) return null;
  return `Task ${task.id} is ${task.status}; only a pending task or your own claim can be delegated.`;
}

// Plan roles such as backend or qa-tester all run as the worker agent.
const AGENT_ROLES = ID_ROLES;

function agentFor(task: MasterPlanTask): string {
  const role = task.assignedSubagent;
  return role && AGENT_ROLES.includes(role) ? role : 'worker';
}

const bareType = (type: string): string => type.replace(/^nativ:/, '');

function taskReason(task: MasterPlanTask, input: DelegationInput): string | null {
  const type = text(input.toolInput.subagent_type);
  const want = agentFor(task);
  if (bareType(type) !== want) return `Task ${task.id} goes to subagent_type "${want}", not "${type}".`;
  const model = text(input.toolInput.model);
  const rec = input.modelOf(task);
  if (model && model !== rec) {
    return rec ? `Use model "${rec}" for ${task.id}, or leave it out.` : `Leave model out for ${task.id}.`;
  }
  return stateReason(task, input.agentId);
}

// A worker type is "worker" or any specialist a task is assigned to.
function isWorkerType(type: string, plan: MasterPlan | null): boolean {
  if (bareType(type) === 'worker') return true;
  return !!plan?.milestones.some((m) => m.tasks.some((t) => t.assignedSubagent === type));
}

/** Why an Agent/Task spawn is refused, or null when it may run. */
export function delegationReason(input: DelegationInput): string | null {
  const rawType = text(input.toolInput.subagent_type);
  if (FREE_TEXT_TYPES.includes(rawType)) return null;
  const type = bareType(rawType);
  const prompt = text(input.toolInput.prompt);
  const id = BRIEF.exec(prompt)?.[1];
  if (!id && ID_ROLES.includes(type)) {
    return ID_ONLY.test(prompt) ? null : `A ${type} takes one id (task, milestone or escalation), not free text.`;
  }
  if (!id && isWorkerType(type, input.plan)) {
    return 'A worker brief is exactly "Implement <taskId>." and nothing else.';
  }
  if (!id) return `Agent type "${rawType}" may not take free text; use a nativ role with an id.`;
  const task = input.plan ? planStore.findTask(input.plan, id)?.task : null;
  if (!task) return `Task ${id} is not in the plan.`;
  return taskReason(task, input);
}

/** Reads the plan for a project root; the hook supplies the model lookup. */
export function delegationReasonAt(root: string, rest: Omit<DelegationInput, 'plan'>): string | null {
  return delegationReason({ ...rest, plan: planStore.readPlan(root) });
}

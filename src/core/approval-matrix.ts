import type {
  Actor, ApprovalAction, ApprovalContext, Approver, ReviewGate,
} from './approval-types.js';

const PM_ACTIONS = new Set<ApprovalAction['kind']>([
  'contract-change', 'lesson', 'style-decision', 'escalation', 'worker-answer',
]);

// A new command that is the old one followed by more `&&` steps keeps the old one unchanged.
function strengthens(oldCmd: string, newCmd: string): boolean {
  const before = oldCmd.trim();
  const after = newCmd.trim();
  if (after === before) return true;
  const prefix = `${before} && `;
  return after.startsWith(prefix) && !/\|\||;|\|(?!\|)/.test(before + after.slice(before.length));
}

function verifyApprover(ctx: ApprovalContext): Approver {
  if (ctx.oldCommand === undefined || ctx.newCommand === undefined) return 'human';
  return strengthens(ctx.oldCommand, ctx.newCommand) ? 'pm' : 'human';
}

/** Table 11.1: who approves an action. Unknown or guardrail actions go to the human. */
export function whoApproves(action: ApprovalAction, ctx: ApprovalContext = {}): Approver {
  if (action.kind === 'verify-command') return verifyApprover(ctx);
  if (action.kind === 'plan-change') return ctx.insideAgreement === false ? 'human' : 'pm';
  return PM_ACTIONS.has(action.kind) ? 'pm' : 'human';
}

/** True when the approver is allowed: same role and same id is self-approval. */
export function noSelfApproval(proposer: Actor, approver: Actor): boolean {
  return !(proposer.role === approver.role && proposer.id === approver.id);
}

/** A PM proposal goes to the architect on another model; others go to the matrix approver. */
export function reviewGateFor(
  proposer: Actor,
  action: ApprovalAction,
  ctx: ApprovalContext = {},
): ReviewGate {
  const approver = whoApproves(action, ctx);
  if (approver !== 'pm' || proposer.role !== 'pm') return { approver };
  return { approver: 'architect', notModel: ctx.pmModel };
}

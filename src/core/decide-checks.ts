import { loadPlanChanges } from './plan-changes.js';
import { goalCoversFiles, isInsideAgreement, readAgreement, readPlanWithHash } from './plan-agreement.js';
import { whoApproves } from './approval-matrix.js';
import { looseningText } from './review/hard-rules.js';
import { resolveSourceRef, SOURCE_HELP } from './source-ref.js';

export const DECIDE_FIELDS = ['goal', 'serves', 'source', 'risk', 'reason'] as const;

export interface DecideCheckInput {
  root: string;
  kind: string;
  id?: string;
  decision: string;
  goal?: string;
  serves?: string;
  source?: string;
  risk?: string;
  reason?: string;
}

/** An extra check (drift, suspension, review); returns a refusal text or null. */
export type DecideGate = (input: DecideCheckInput) => string | null;

function missingField(input: DecideCheckInput): string | null {
  const absent = DECIDE_FIELDS.find((f) => !input[f]?.trim());
  return absent ? `decide needs --${absent} (all of: ${DECIDE_FIELDS.map((f) => `--${f}`).join(' ')}).` : null;
}

function riskRefusal(risk: string): string | null {
  if (risk === 'high') return '--risk high is a decision card for the human, not for the PM.';
  return ['low', 'medium'].includes(risk) ? null : `--risk must be low or medium, not "${risk}".`;
}

function servesFiles(root: string, taskId: string): string[] {
  const plan = readPlanWithHash(root)?.plan;
  const tasks = plan?.milestones.flatMap((m) => m.tasks) ?? [];
  return tasks.find((t) => t.id === taskId)?.targetFiles ?? [];
}

function goalRefusal(input: DecideCheckInput): string | null {
  const { root, goal, serves } = input;
  if (!readAgreement(root)?.goals.some((g) => g.id === goal)) return `Goal ${goal} is not in the agreement.`;
  if (!isInsideAgreement(root, serves!)) return `Task ${serves} is not in an agreed milestone.`;
  if (goalCoversFiles(root, goal!, servesFiles(root, serves!))) return null;
  return `Files of ${serves} fall outside the areas of goal ${goal}.`;
}

function looseningRefusal(input: DecideCheckInput): string | null {
  const texts = [input.reason ?? ''];
  if (input.kind === 'plan-change') {
    const change = loadPlanChanges(input.root).changes.find((c) => c.id === input.id);
    texts.push(change?.change.notes ?? '', change?.change.verificationCommand ?? '');
    if (change?.change.verificationCommand !== undefined && weaker(input.root, change)) {
      return 'That change weakens the check command; the human decides it.';
    }
  }
  return texts.some(looseningText) ? 'The text loosens a guardrail; the human decides it.' : null;
}

function weaker(root: string, change: { taskId: string; change: { verificationCommand?: string } }): boolean {
  const tasks = readPlanWithHash(root)?.plan.milestones.flatMap((m) => m.tasks) ?? [];
  const oldCommand = tasks.find((t) => t.id === change.taskId)?.verificationCommand;
  const action = { kind: 'verify-command' } as Parameters<typeof whoApproves>[0];
  const ctx = { oldCommand, newCommand: change.change.verificationCommand };
  return whoApproves(action, ctx) === 'human';
}

/** Checks the decide fields and the hard pre-checks; returns the first refusal or null. */
export function runDecideChecks(input: DecideCheckInput, gates: DecideGate[] = []): string | null {
  const missing = missingField(input);
  if (missing) return missing;
  const source = resolveSourceRef(input.root, input.source);
  const own = riskRefusal(input.risk!) ?? goalRefusal(input)
    ?? (source.ok ? null : `${source.reason} ${SOURCE_HELP}`) ?? looseningRefusal(input);
  if (own) return own;
  for (const gate of gates) {
    const refusal = gate(input);
    if (refusal) return refusal;
  }
  return null;
}

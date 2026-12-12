// Files architect and human lesson routes through the existing plan, escalation and card paths.
import path from 'node:path';
import { loadCandidates, saveCandidates } from '../core/lessons/candidates.js';
import type { Candidate } from '../core/lessons/candidates.js';
import { routeCandidate } from '../core/lessons/route.js';
import type { FilesOf, Route } from '../core/lessons/route.js';
import { appendEscalation } from '../modules/governance/index.js';
import type { EscalationRecord } from '../modules/state/index.js';
import { proposePlan, type ProposePlanInput } from './plan.js';

/** Item 4 of the critical list: loosening a guardrail. */
const GUARDRAIL_ITEM = 4;

type Routed = Candidate & { routedAt?: string };

export interface CardInput { item: number; reason: string }
export interface EscalationInput { taskId: string; type: string; summary: string; paths: string[] }

export interface RouteDeps {
  proposePlan?: (root: string, input: ProposePlanInput) => { ok: boolean };
  fileEscalation?: (root: string, input: EscalationInput) => string;
  openCard: (root: string, input: CardInput) => void;
}

export interface RouteResult { filed: number; failed: number }

function defaultEscalation(root: string, input: EscalationInput): string {
  return appendEscalation(root, (id): EscalationRecord => ({
    id,
    taskId: input.taskId,
    type: input.type as EscalationRecord['type'],
    reportedBy: 'lesson-mining',
    timestamp: new Date().toISOString(),
    summary: input.summary,
    details: input.summary,
    affectedContracts: input.paths,
    stage: 'pm',
    status: 'pending_review',
  }), { style: 'sequential', position: 'last', projectName: path.basename(root) });
}

function describe(c: Candidate, reason: string): string {
  return `Repeated ${c.kind} in ${c.area || 'the project'}: ${reason}`.slice(0, 400);
}

function fileArchitect(root: string, c: Candidate, r: Extract<Route, { route: 'architect' }>,
  deps: RouteDeps): boolean {
  const taskId = c.evidence[0]?.taskId;
  if (!taskId) return false;
  const summary = describe(c, r.reason);
  if (r.via === 'escalation') {
    const file = deps.fileEscalation ?? defaultEscalation;
    file(root, { taskId, type: 'contract_drift', summary, paths: r.paths });
    return true;
  }
  const propose = deps.proposePlan ?? proposePlan;
  return propose(root, { taskId, notes: summary, reason: summary }).ok;
}

function fileOne(root: string, c: Candidate, r: Route, deps: RouteDeps): boolean {
  if (r.route === 'architect') return fileArchitect(root, c, r, deps);
  if (r.route !== 'human') return false;
  deps.openCard(root, { item: GUARDRAIL_ITEM, reason: describe(c, r.reason) });
  return true;
}

/** Files each unrouted architect or human candidate once and marks it; never makes a lesson. */
export function fileRoutedCandidates(
  root: string, file: string, filesOf: FilesOf, deps: RouteDeps,
): RouteResult {
  const store = loadCandidates(file);
  const result: RouteResult = { filed: 0, failed: 0 };
  for (const c of store.candidates as Routed[]) {
    if (c.status !== 'open' || c.routedAt) continue;
    const route = routeCandidate(c, filesOf);
    if (route.route === 'lesson') continue;
    if (!fileOne(root, c, route, deps)) { result.failed++; continue; }
    c.routedAt = new Date().toISOString();
    result.filed++;
  }
  saveCandidates(file, store);
  return result;
}

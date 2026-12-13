import { legacyRelPath } from '../../modules/state/index.js';
import type { Candidate } from './candidates.js';

export const CONTRACTS = [
  legacyRelPath('dbSchema'),
  legacyRelPath('apiContracts'),
  legacyRelPath('uiSpecs'),
  legacyRelPath('plan'),
  legacyRelPath('codeStyle'),
  legacyRelPath('learnings'),
];

export const GUARDRAIL_GLOBS = [
  '.claude/settings*.json',
  '.claude/agents/**',
  'AGENTS.md',
  'CLAUDE.md',
  '.ai/subagents/**',
  '.ai/directives/**',
  'src/hooks/**',
  'src/core/review/hard-rules*',
  'src/core/critical-list.ts',
  'src/core/approval-matrix.ts',
];

export type Route =
  | { route: 'lesson' }
  | { route: 'architect'; via: 'plan-proposal' | 'escalation'; reason: string; paths: string[] }
  | { route: 'human'; reason: string; paths: string[] };

export type FilesOf = (taskId: string) => string[];

const CONTRACT_TYPES = ['schema_flaw', 'contract_drift'];

function globToRegExp(glob: string): RegExp {
  const body = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*/g, '\u0000')
    .replace(/\*/g, '[^/]*')
    .replace(/\u0000/g, '.*');
  return new RegExp('^' + body + '$');
}

const GUARDRAIL_RES = GUARDRAIL_GLOBS.map(globToRegExp);

function normalize(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '');
}

function evidencePaths(c: Candidate, filesOf: FilesOf): string[] {
  const all = c.evidence.flatMap((e) => filesOf(e.taskId)).map(normalize);
  return [...new Set(all)];
}

function escalationType(kind: string): string | undefined {
  if (!kind.startsWith('escalate:')) return undefined;
  return kind.slice('escalate:'.length);
}

export function routeCandidate(c: Candidate, filesOf: FilesOf): Route {
  const paths = evidencePaths(c, filesOf);
  const guard = paths.filter((p) => GUARDRAIL_RES.some((re) => re.test(p)));
  if (guard.length > 0) {
    return { route: 'human', reason: 'evidence touches guardrail files', paths: guard };
  }
  const contract = paths.filter((p) => CONTRACTS.includes(p));
  const type = escalationType(c.kind);
  const byType = type !== undefined && CONTRACT_TYPES.includes(type);
  if (contract.length === 0 && !byType) return { route: 'lesson' };
  const via = c.kind.startsWith('escalate:') ? 'escalation' : 'plan-proposal';
  const reason = contract.length > 0 ? 'evidence touches contract files' : `escalation type ${type}`;
  return { route: 'architect', via, reason, paths: contract };
}

export function candidatesFor(
  candidates: Candidate[],
  routeName: Route['route'],
  filesOf: FilesOf,
): Candidate[] {
  return candidates.filter((c) => routeCandidate(c, filesOf).route === routeName);
}

// One table of roles. Harness roles run agents; task roles label plan tasks.
export type RoleKind = 'harness' | 'task';

export interface RoleEntry {
  id: string;
  kind: RoleKind;
  // The id this one is an alias of; absent when it is canonical.
  aliasOf?: string;
  // File under .claude/agents, or null when the role has none.
  agentFile: string | null;
  // Shell verbs only this role may run.
  verbs: readonly string[];
  // What the write hook lets this role change.
  writeScope: WriteScope;
  // Short job text shown in Studio, or null for task roles.
  studioLabel: string | null;
  // Name an activity lane carries, or null when none.
  lane: string | null;
  // True when a plan task may be assigned to this role.
  assignable: boolean;
}

export type WriteScope = 'contracts' | 'docs' | 'none' | 'targetFiles';

const HARNESS_IDS = [
  'architect', 'pm', 'worker', 'verifier', 'explorer', 'documenter', 'researcher', 'triage',
] as const;

const TASK_IDS = [
  'backend', 'frontend', 'database', 'qa-tester', 'flutter-developer', 'devops-agent',
  'security-auditor', 'db-migration', 'documenter',
] as const;

const TASK_ALIASES: Record<string, string> = {
  'database-agent': 'database',
  'backend-agent': 'backend',
  'frontend-agent': 'frontend',
  'qa-agent': 'qa-tester',
};

const AGENT_FILES: Record<string, string> = {
  architect: 'architect.md', worker: 'worker.md', verifier: 'verifier.md',
  explorer: 'explorer.md', researcher: 'researcher.md', documenter: 'documenter.md',
};

const STUDIO_LABELS: Record<string, string> = {
  worker: 'Builds one task', architect: 'Designs contracts', pm: 'Runs the loop',
  verifier: 'Checks milestones', explorer: 'Maps the code', documenter: 'Updates docs',
  researcher: 'Looks things up', triage: 'Sorts escalations',
};

const WRITE_SCOPES: Record<string, WriteScope> = {
  architect: 'contracts', documenter: 'docs', researcher: 'none',
};

// Roles whose activity lane carries their own name; the pm lane is 'main'.
const LANE_IDS = [
  'architect', 'worker', 'verifier', 'explorer', 'documenter', 'researcher', 'backend',
  'frontend', 'database', 'db-migration', 'devops-agent', 'flutter-developer', 'qa-tester',
  'security-auditor',
];

// Same order as SUBAGENT_TYPES in the scanner.
const ASSIGNABLE_IDS = [
  'backend', 'frontend', 'database', 'qa-tester', 'flutter-developer', 'devops-agent',
  'security-auditor', 'db-migration', 'documenter',
  'database-agent', 'backend-agent', 'frontend-agent', 'qa-agent',
];

// Literal copy of PM_ONLY_VERBS (caller.ts); a test keeps the two equal, as this file has no imports.
const PM_ROW_VERBS = [
  'decide', 'task answer', 'escalation settle', 'card open',
  'skills map', 'parts on', 'parts off', 'release prepare', 'finding answer',
  'dev link', 'dev unlink',
];

function verbsOf(id: string): readonly string[] {
  if (id === 'architect') return ['plan edit', 'escalation resolve'];
  return id === 'pm' ? PM_ROW_VERBS : [];
}

function makeEntry(id: string, kind: RoleKind, aliasOf?: string): RoleEntry {
  const entry: RoleEntry = {
    id,
    kind,
    agentFile: AGENT_FILES[id] ?? null,
    verbs: verbsOf(id),
    writeScope: WRITE_SCOPES[id] ?? 'targetFiles',
    studioLabel: kind === 'harness' ? STUDIO_LABELS[id] : null,
    lane: id === 'pm' ? 'main' : LANE_IDS.includes(id) ? id : null,
    assignable: ASSIGNABLE_IDS.includes(id),
  };
  if (aliasOf) entry.aliasOf = aliasOf;
  return entry;
}

const harness: RoleEntry[] = HARNESS_IDS.map((id) => makeEntry(id, 'harness'));
const tasks: RoleEntry[] = TASK_IDS.filter((id) => !(HARNESS_IDS as readonly string[]).includes(id))
  .map((id) => makeEntry(id, 'task'));
const aliases: RoleEntry[] = Object.entries(TASK_ALIASES)
  .map(([id, aliasOf]) => makeEntry(id, 'task', aliasOf));

export const ROLE_TABLE: readonly RoleEntry[] = [...harness, ...tasks, ...aliases];

function stripPrefix(role: string): string {
  return role.replace(/^nativ:/, '');
}

export function isRole(role: string): boolean {
  return ROLE_TABLE.some((entry) => entry.id === stripPrefix(role));
}

export function canonicalRole(role: string): string | null {
  const entry = ROLE_TABLE.find((e) => e.id === stripPrefix(role));
  if (!entry) return null;
  return entry.aliasOf ?? entry.id;
}

export function rolesOfKind(kind: RoleKind): string[] {
  return ROLE_TABLE.filter((entry) => entry.kind === kind).map((entry) => entry.id);
}

export function laneRoles(): string[] {
  return ROLE_TABLE.flatMap((entry) => (entry.lane ? [entry.lane] : []));
}

export function assignableRoles(): string[] {
  return ASSIGNABLE_IDS.filter((id) => ROLE_TABLE.some((e) => e.id === id && e.assignable));
}

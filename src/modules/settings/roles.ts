// One table of roles. Harness roles run agents; task roles label plan tasks.
export type RoleKind = 'harness' | 'task';

export interface RoleEntry {
  id: string;
  kind: RoleKind;
  // The id this one is an alias of; absent when it is canonical.
  aliasOf?: string;
}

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

const harness: RoleEntry[] = HARNESS_IDS.map((id) => ({ id, kind: 'harness' }));
const tasks: RoleEntry[] = TASK_IDS.filter((id) => !(HARNESS_IDS as readonly string[]).includes(id))
  .map((id) => ({ id, kind: 'task' }));
const aliases: RoleEntry[] = Object.entries(TASK_ALIASES)
  .map(([id, aliasOf]) => ({ id, kind: 'task', aliasOf }));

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

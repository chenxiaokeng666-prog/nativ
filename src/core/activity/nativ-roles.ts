// The nativ role names a lane can carry, with or without the `nativ:` prefix.
const NATIV_ROLES = new Set([
  'architect',
  'worker',
  'verifier',
  'explorer',
  'backend',
  'frontend',
  'database',
  'db-migration',
  'devops-agent',
  'flutter-developer',
  'qa-tester',
  'security-auditor',
  'documenter',
  'researcher',
  'main',
]);

export function isNativRole(role: string | null | undefined): boolean {
  if (!role) return false;
  return NATIV_ROLES.has(role.replace(/^nativ:/, ''));
}

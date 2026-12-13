import { laneRoles } from '../../modules/state/index.js';

// The nativ role names a lane can carry, with or without the `nativ:` prefix.
const NATIV_ROLES = new Set(laneRoles());

export function isNativRole(role: string | null | undefined): boolean {
  if (!role) return false;
  return NATIV_ROLES.has(role.replace(/^nativ:/, ''));
}

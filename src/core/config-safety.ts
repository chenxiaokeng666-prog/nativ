/**
 * nativ · Configuration safety: broad allows, bypass mode and enforcement off.
 *
 * Pure checks over already-parsed Claude settings objects. Report only; nothing here edits a file.
 */

import { redactSecrets } from '../modules/state/index.js';
import type { EnforcementMode } from '../modules/settings/index.js';

export type SafetySeverity = 'ok' | 'warn' | 'risk';

export interface SafetyFinding {
  id: string;
  severity: SafetySeverity;
  message: string;
  fix: string;
}

export interface SettingsScope {
  /** Label such as `user`, `project` or `local`. */
  scope: string;
  /** Parsed settings JSON, or null when the file is missing. */
  settings: unknown;
}

export interface ConfigSafetyInput {
  scopes: SettingsScope[];
  enforcement: EnforcementMode;
  /** True for the prototype profile, where `warn` is the expected mode. */
  prototype: boolean;
}

const BROAD_ALLOWS: ReadonlySet<string> = new Set([
  'Bash', 'Bash(*)', 'Bash(* *)', 'Write', 'Edit', 'Write(**)', 'Edit(**)', 'mcp__*',
]);

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function allowList(settings: unknown): string[] {
  const allow = asRecord(asRecord(settings).permissions).allow;
  if (!Array.isArray(allow)) return [];
  return allow.filter((entry): entry is string => typeof entry === 'string');
}

function broadAllowFindings({ scope, settings }: SettingsScope): SafetyFinding[] {
  const broad = allowList(settings).map((e) => e.trim()).filter((e) => BROAD_ALLOWS.has(e));
  return broad.map((entry) => ({
    id: 'broad-allow',
    severity: 'risk' as const,
    message: `${scope} settings allow "${redactSecrets(entry)}" with no narrowing.`,
    fix: `Replace "${entry}" in ${scope} permissions.allow with specific commands or paths.`,
  }));
}

function bypassFindings({ scope, settings }: SettingsScope): SafetyFinding[] {
  const mode = asRecord(asRecord(settings).permissions).defaultMode;
  if (mode !== 'bypassPermissions') return [];
  return [{
    id: 'bypass-permissions',
    severity: 'risk',
    message: `${scope} settings set defaultMode to bypassPermissions, so no tool call asks first.`,
    fix: `Remove defaultMode "bypassPermissions" from ${scope} settings.`,
  }];
}

function enforcementFindings(mode: EnforcementMode, prototype: boolean): SafetyFinding[] {
  if (mode === 'off') {
    return [{
      id: 'enforcement-off',
      severity: 'risk',
      message: 'Enforcement is off, so agents can write outside their task files.',
      fix: 'Set "enforcement" to "warn" or "block" in .nativ/config.json.',
    }];
  }
  if (mode === 'warn' && !prototype) {
    return [{
      id: 'enforcement-warn',
      severity: 'warn',
      message: 'Enforcement only warns; out-of-scope writes are still allowed.',
      fix: 'Set "enforcement" to "block" in .nativ/config.json.',
    }];
  }
  return [];
}

/** Returns every finding; an empty list means the checks found nothing. */
export function checkConfigSafety(input: ConfigSafetyInput): SafetyFinding[] {
  const fromScopes = input.scopes.flatMap((s) => [...broadAllowFindings(s), ...bypassFindings(s)]);
  return [...fromScopes, ...enforcementFindings(input.enforcement, input.prototype)];
}

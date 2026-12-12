// Pure check: the nativ plugin hooks exist and no Claude settings switch them off.
export interface SafetyFinding {
  id: string;
  severity: 'error' | 'warning';
  message: string;
  fix: string;
}

export interface HookSafetyInput {
  /** Parsed plugin/hooks/hooks.json, or null when it is missing. */
  pluginHooks: unknown;
  /** Parsed Claude settings files (user, project, local); missing ones are left out. */
  settings: unknown[];
}

const GUARD_COMMAND = 'hook check';

function asRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function hasGuardHook(pluginHooks: unknown): boolean {
  const groups = asRecord(asRecord(pluginHooks).hooks).PreToolUse;
  if (!Array.isArray(groups)) return false;
  return groups.some((group) => {
    const inner = asRecord(group).hooks;
    if (!Array.isArray(inner)) return false;
    return inner.some((h) => String(asRecord(h).command ?? '').includes(GUARD_COMMAND));
  });
}

function disablesAllHooks(settings: unknown[]): boolean {
  return settings.some((s) => asRecord(s).disableAllHooks === true);
}

function disablesPlugin(settings: unknown[]): boolean {
  return settings.some((s) => {
    const plugins = asRecord(asRecord(s).enabledPlugins);
    return Object.entries(plugins).some(([name, on]) => name.startsWith('nativ@') && on === false);
  });
}

export function checkPluginHooks(input: HookSafetyInput): SafetyFinding[] {
  const findings: SafetyFinding[] = [];
  if (!hasGuardHook(input.pluginHooks)) {
    findings.push({
      id: 'plugin-hooks-missing',
      severity: 'error',
      message: 'The nativ plugin has no PreToolUse guard hook, so writes are not checked.',
      fix: 'Reinstall the nativ plugin so hooks/hooks.json includes `hook check`.',
    });
  }
  if (disablesAllHooks(input.settings)) {
    findings.push({
      id: 'plugin-hooks-disabled',
      severity: 'error',
      message: 'Claude settings set disableAllHooks, which turns the nativ guard off.',
      fix: 'Remove disableAllHooks from your Claude settings.',
    });
  }
  if (disablesPlugin(input.settings)) {
    findings.push({
      id: 'plugin-disabled',
      severity: 'error',
      message: 'The nativ plugin is disabled in enabledPlugins, so its hooks do not run.',
      fix: 'Set the nativ plugin to true in enabledPlugins or remove the entry.',
    });
  }
  return findings;
}

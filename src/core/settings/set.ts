import { loadSettings, writeSettings } from './load.js';
import { ROLES, type SettingsRole } from './schema.js';

export interface SettingChange {
  key: string;
  oldValue: unknown;
  newValue: unknown;
}

const ROLE_FIELDS = ['provider', 'model', 'effort'];
const BOOLEAN_KEYS = ['routing.allowStrongerModel', 'routing.auto'];

function parseList(value: string): unknown {
  const text = value.trim();
  if (text.startsWith('[')) {
    try {
      return JSON.parse(text);
    } catch {
      throw new Error('Setting checks.project must be a JSON array or a comma list.');
    }
  }
  return text === '' ? [] : text.split(',').map((item) => item.trim());
}

function parseBoolean(key: string, value: string): boolean {
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new Error(`Setting ${key} must be true or false.`);
}

// "null" clears a model or effort so the provider default applies.
function parseRoleValue(field: string, value: string): string | null {
  if (field === 'provider') return value;
  return value === 'null' ? null : value;
}

function roleKey(key: string): { role: SettingsRole; field: string } | null {
  const [head, role, field, ...rest] = key.split('.');
  if (head !== 'roles' || rest.length) return null;
  if (!ROLES.includes(role as SettingsRole) || !ROLE_FIELDS.includes(field)) return null;
  return { role: role as SettingsRole, field };
}

export function settingKeys(): string[] {
  const roleKeys = ROLES.flatMap((role) => ROLE_FIELDS.map((f) => `roles.${role}.${f}`));
  return [...roleKeys, 'checks.project', ...BOOLEAN_KEYS];
}

function patchOf(key: string, value: string): Record<string, unknown> {
  const target = roleKey(key);
  if (target) {
    return { roles: { [target.role]: { [target.field]: parseRoleValue(target.field, value) } } };
  }
  if (key === 'checks.project') return { checks: { project: parseList(value) } };
  if (BOOLEAN_KEYS.includes(key)) {
    const [section, name] = key.split('.');
    return { [section]: { [name]: parseBoolean(key, value) } };
  }
  throw new Error(`Unknown setting ${key}. Settable: ${settingKeys().join(', ')}.`);
}

function valueAt(root: string, key: string): unknown {
  let current: unknown = loadSettings(root);
  for (const part of key.split('.')) current = (current as Record<string, unknown>)[part];
  return current;
}

// Validates through the schema before anything is written; a rejected value leaves the file alone.
export function setSetting(root: string, key: string, value: string): SettingChange {
  const patch = patchOf(key, value);
  const oldValue = valueAt(root, key);
  writeSettings(root, patch);
  return { key, oldValue, newValue: valueAt(root, key) };
}

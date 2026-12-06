import fs from 'node:fs';
import path from 'node:path';
import { resolveState, statePath, STATE_NAMES } from '../modules/state/index.js';
import crypto from 'node:crypto';
import { AuditLogEntry, ContractPatch } from './types.js';
import { withFileLockSync, writeJsonAtomicSync } from '../core/lock-manager.js';
import { childOf, readDoc } from '../modules/governance/index.js';

export function getContractHash(filePath: string): string | null {
  if (!fs.existsSync(filePath)) return null;
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    return crypto.createHash('sha256').update(content).digest('hex');
  } catch {
    return null;
  }
}

export function appendAuditLog(targetDir: string, entry: AuditLogEntry): void {
  const auditPath = statePath(resolveState(targetDir), 'auditLog');
  try {
    fs.mkdirSync(path.dirname(auditPath), { recursive: true });
    fs.appendFileSync(auditPath, JSON.stringify(entry) + '\n', 'utf8');
  } catch {
    // Non-fatal
  }
}

export function applyDbPatch(schema: any, patch: ContractPatch): any {
  const { operation, path: targetPath, value } = patch;
  const segments = targetPath.toLowerCase().split('.').filter(Boolean);
  const tableName = segments[0] === 'tables' ? segments[1] : segments[0];
  const targetType = segments.includes('columns')
    ? 'column'
    : (segments.includes('indexes') ? 'index' : (segments.includes('foreignkeys') ? 'foreignKey' : 'table'));
  const propertyName = segments.length > 2 ? segments[segments.length - 1] : undefined;

  schema.tables = schema.tables || [];

  if (operation === 'ADD') {
    if (targetType === 'table') {
      schema.tables.push(value || { name: tableName, columns: [], indexes: [], foreignKeys: [] });
    } else {
      const table = schema.tables.find((t: any) => t.name?.toLowerCase() === tableName.toLowerCase());
      if (table) {
        if (targetType === 'column') {
          table.columns = table.columns || [];
          table.columns.push(value || { name: propertyName, type: 'TEXT', nullable: true });
        } else if (targetType === 'index') {
          table.indexes = table.indexes || [];
          table.indexes.push(value);
        } else if (targetType === 'foreignKey') {
          table.foreignKeys = table.foreignKeys || [];
          table.foreignKeys.push(value);
        }
      }
    }
  } else if (operation === 'ALTER') {
    const table = schema.tables.find((t: any) => t.name?.toLowerCase() === tableName.toLowerCase());
    if (table && targetType === 'column' && propertyName) {
      const colIdx = table.columns?.findIndex((c: any) => c.name?.toLowerCase() === propertyName.toLowerCase());
      if (colIdx !== undefined && colIdx >= 0) {
        table.columns[colIdx] = { ...table.columns[colIdx], ...value };
      }
    }
  }

  schema.updatedAt = new Date().toISOString();
  return schema;
}

function findKey(obj: any, key: string): string | undefined {
  return Object.keys(obj).find((k) => k.toLowerCase() === key.toLowerCase());
}

function isPlainObject(v: any): boolean {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

// Merge an object value into a response body when the path stops at the response or its status.
function mergeResponseBody(ep: any, rest: string[], value: any): void {
  ep.responses = ep.responses || {};
  const status = rest.find((s) => /^\d{3}$/.test(s)) || '200';
  ep.responses[status] = ep.responses[status] || { description: 'Success', body: {} };
  if (isPlainObject(value)) {
    ep.responses[status].body = { ...ep.responses[status].body, ...value };
  }
}

// Walk to the object holding the last key; ADD creates missing steps, others stop.
function walkToParent(ep: any, steps: string[], create: boolean): any {
  let node = ep;
  for (const step of steps) {
    const key = findKey(node, step);
    if (key !== undefined && isPlainObject(node[key])) {
      node = node[key];
    } else if (create && key === undefined) {
      node[step] = {};
      node = node[step];
    } else {
      return undefined;
    }
  }
  return node;
}

function applyFieldOp(ep: any, rest: string[], operation: string, value: any): void {
  const parent = walkToParent(ep, rest.slice(0, -1), operation === 'ADD');
  if (!parent) return;
  const last = rest[rest.length - 1];
  const existing = findKey(parent, last);
  if (operation === 'ADD') {
    parent[existing ?? last] = value;
  } else if (existing === undefined) {
    return;
  } else if (operation === 'ALTER') {
    parent[existing] = value;
  } else if (operation === 'DROP') {
    delete parent[existing];
  } else if (operation === 'RENAME' && typeof value === 'string' && value) {
    parent[value] = parent[existing];
    if (value !== existing) delete parent[existing];
  }
}

function applyEndpointOp(contracts: any, ep: any, operation: string, value: any): void {
  if (operation === 'DROP' && ep) {
    contracts.endpoints.splice(contracts.endpoints.indexOf(ep), 1);
  } else if (operation === 'ALTER' && ep && isPlainObject(value)) {
    Object.assign(ep, value);
  }
}

export function applyApiPatch(contracts: any, patch: ContractPatch): any {
  const { operation, path: targetPath, value } = patch;
  const parts = targetPath.split('.').filter(Boolean);
  const skip = parts[0]?.toLowerCase() === 'endpoints' ? 1 : 0;
  const idOrPath = (parts[skip] || '').toLowerCase();
  const rest = parts.slice(skip + 1);
  if (rest[0]?.toLowerCase() === 'response') rest[0] = 'responses';
  if (rest[0]?.toLowerCase() === 'queryparams') rest.unshift('request');

  contracts.endpoints = contracts.endpoints || [];
  const ep = contracts.endpoints.find(
    (e: any) => e.id?.toLowerCase() === idOrPath || e.path?.toLowerCase() === idOrPath
  );

  if (operation === 'ADD' && rest.length <= 1 && value?.path && value?.method) {
    contracts.endpoints.push(value);
  } else if (!ep) {
    // Nothing matches the path; the caller sees an unchanged contract.
  } else if (rest.length === 0) {
    applyEndpointOp(contracts, ep, operation, value);
  } else if (operation === 'ADD' && rest[0].toLowerCase() === 'responses' && rest.length <= 2) {
    mergeResponseBody(ep, rest, value);
  } else {
    applyFieldOp(ep, rest, operation, value);
  }

  contracts.updatedAt = new Date().toISOString();
  return contracts;
}

/** True when two contracts differ in anything but the updatedAt stamp. */
export function contractContentChanged(before: any, after: any): boolean {
  const strip = (c: any) => JSON.stringify({ ...c, updatedAt: undefined });
  return strip(before) !== strip(after);
}

/** False when the write failed; the shared helper retries Windows sharing violations before giving up. */
export function atomicWriteJson(filePath: string, data: any): boolean {
  try {
    writeJsonAtomicSync(filePath, data);
    return true;
  } catch {
    return false;
  }
}

export function contractFileFor(target: ContractPatch['target']): string {
  return STATE_NAMES[target === 'db_schema' ? 'dbSchema' : 'apiContracts'].rel;
}

export function applyPatch(contract: any, patch: ContractPatch): any {
  return patch.target === 'db_schema' ? applyDbPatch(contract, patch) : applyApiPatch(contract, patch);
}

export type ContractName = ContractPatch['target'];

/** Absolute path of a contract file under a project root (a sandbox root works too). */
export function contractPath(root: string, name: ContractName): string {
  return statePath(resolveState(root), name === 'db_schema' ? 'dbSchema' : 'apiContracts');
}

/** Parsed contract, or null when the file is missing. Throws on unreadable or invalid JSON. */
export function readContract<T = any>(root: string, name: ContractName): T | null {
  const filePath = contractPath(root, name);
  if (!fs.existsSync(filePath)) return null;
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

function writeContractText(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

/** Seeds a contract; keeps an existing file unless overwrite is set. Returns true when written. */
export function seedContract(
  root: string,
  name: ContractName,
  content: string,
  opts: { overwrite?: boolean } = {},
): boolean {
  const filePath = contractPath(root, name);
  if (fs.existsSync(filePath) && !opts.overwrite) return false;
  writeContractText(filePath, content);
  return true;
}

/** Replaces a whole contract with pretty JSON and returns its path. */
export function replaceContract(root: string, name: ContractName, data: unknown): string {
  const filePath = contractPath(root, name);
  writeContractText(filePath, `${JSON.stringify(data, null, 2)}\n`);
  return filePath;
}

/** Restores a contract to earlier text, or removes it when it did not exist before. */
export function restoreContractPath(root: string, name: ContractName, previous: string | null): void {
  const filePath = contractPath(root, name);
  if (previous === null) {
    fs.rmSync(filePath, { force: true });
    return;
  }
  writeContractText(filePath, previous);
}

type Json = Record<string, any>;

function getPath(obj: Json, keys: string[]): unknown {
  return keys.reduce<any>((o, k) => childOf(o, k), obj);
}

function setPath(obj: Json, keys: string[], value: unknown, remove: boolean): void {
  const parent = keys.slice(0, -1).reduce<any>((o, k) => {
    if (!Array.isArray(o)) return (o[k] ??= {});
    return childOf(o, k);
  }, obj);
  const last = keys[keys.length - 1];
  if (!Array.isArray(parent)) {
    if (remove) delete parent[last];
    else parent[last] = value;
    return;
  }
  const at = parent.findIndex((i) => [i?.name, i?.path, i?.id].includes(last));
  if (remove) {
    if (at >= 0) parent.splice(at, 1);
  } else if (at >= 0) parent[at] = value;
  else parent.push(value);
}

/** Puts back the value a patch replaced; refuses when the value changed since. */
export function restorePatchedValue(root: string, before: Json): string | null {
  const file = contractPath(root, before.target);
  const keys = String(before.path).split('.');
  return withFileLockSync(file, () => {
    const doc = readDoc(file);
    if (!doc) return `${before.target}.json cannot be read, so nothing was changed.`;
    const now = getPath(doc, keys);
    const drifted = 'applied' in before && JSON.stringify(now) !== JSON.stringify(before.applied);
    if (drifted) return `${before.path} in ${before.target} changed since the patch was applied.`;
    setPath(doc, keys, before.value, !('value' in before));
    writeJsonAtomicSync(file, doc);
    return null;
  });
}

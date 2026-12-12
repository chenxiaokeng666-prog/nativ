import fs from 'node:fs';
import path from 'node:path';
import { loadLearnings } from '../modules/learning/index.js';
import { readEvents } from '../modules/insights/index.js';
import { resolveState, statePath } from '../modules/state/index.js';
import type { StateName } from '../modules/state/index.js';

export const SOURCE_KINDS = ['plan', 'contract', 'lesson', 'answer', 'finding'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export interface SourceRef {
  kind: SourceKind;
  value: string;
}

export type SourceResult = { ok: true; ref: SourceRef } | { ok: false; reason: string };

const CONTRACT_NAMES: Record<string, StateName> = {
  db_schema: 'dbSchema', api_contracts: 'apiContracts', ui_specs: 'uiSpecs',
};
const SECRET_FILE = /(^|[\\/])(\.env(\..*)?|[^\\/]*\.(pem|key)|\.nativ[\\/][^\\/]*\.local\.json)$/i;

export const SOURCE_HELP = 'Use one of plan:<path>, contract:<name>, lesson:<id>, answer:<id>, finding:<id>.';

/** Parses `kind:value`; null when the kind is not one of the five. */
export function parseSourceRef(text: string | undefined): SourceRef | null {
  const at = (text ?? '').indexOf(':');
  if (at < 1) return null;
  const kind = text!.slice(0, at);
  const value = text!.slice(at + 1).trim();
  if (!value || !(SOURCE_KINDS as readonly string[]).includes(kind)) return null;
  return { kind: kind as SourceKind, value };
}

function planPathRefusal(root: string, value: string): string | null {
  const abs = path.resolve(root, value);
  const rel = path.relative(root, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return 'A plan path must stay inside the project.';
  if (SECRET_FILE.test(rel)) return 'A plan path cannot name a secret file.';
  return fs.existsSync(abs) ? null : `No file at ${value}.`;
}

function answerExists(root: string, id: string): boolean {
  const file = statePath(resolveState(root), 'answers');
  if (!fs.existsSync(file)) return false;
  const all = JSON.parse(fs.readFileSync(file, 'utf8')) as Array<{ id: string }>;
  return all.some((a) => a.id === id);
}

function findingExists(root: string, id: string): boolean {
  return readEvents(root).events.some(
    (e) => e.kind === 'finding' && (e.data as { id?: string }).id === id,
  );
}

function missing(ref: SourceRef, found: boolean): string | null {
  return found ? null : `No ${ref.kind} "${ref.value}" found.`;
}

function refusalFor(root: string, ref: SourceRef): string | null {
  const { kind, value } = ref;
  if (kind === 'plan') return planPathRefusal(root, value);
  if (kind === 'contract') {
    const name = CONTRACT_NAMES[value];
    return missing(ref, !!name && fs.existsSync(statePath(resolveState(root), name)));
  }
  if (kind === 'lesson') {
    return missing(ref, loadLearnings(root).learnings.some((l) => l.id === value));
  }
  if (kind === 'answer') return missing(ref, answerExists(root, value));
  return missing(ref, findingExists(root, value));
}

/** Parses and checks that the target exists; the reason says how to fix it. */
export function resolveSourceRef(root: string, text: string | undefined): SourceResult {
  const ref = parseSourceRef(text);
  if (!ref) return { ok: false, reason: `Bad source "${text ?? ''}". ${SOURCE_HELP}` };
  const reason = refusalFor(root, ref);
  return reason ? { ok: false, reason } : { ok: true, ref };
}

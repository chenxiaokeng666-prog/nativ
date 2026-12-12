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
  if (!fs.existsSync(abs)) return `No file at ${value}.`;
  if (!fs.statSync(abs).isFile()) return 'A plan source must be a file.';
  // A link inside the project may point outside it, so check the real path too.
  const real = path.relative(fs.realpathSync(root), fs.realpathSync(abs));
  if (real.startsWith('..') || path.isAbsolute(real)) return 'A plan path must stay inside the project.';
  return SECRET_FILE.test(real) ? 'A plan path cannot name a secret file.' : null;
}

function answerExists(root: string, id: string): boolean {
  const file = statePath(resolveState(root), 'answers');
  if (!fs.existsSync(file)) return false;
  let all: unknown;
  try {
    all = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    throw new Error('The answers file is damaged; fix or remove it.');
  }
  if (!Array.isArray(all)) throw new Error('The answers file is not a list; fix or remove it.');
  return all.some((a: { id?: string }) => a?.id === id);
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
  if (kind === 'answer') {
    try {
      return missing(ref, answerExists(root, value));
    } catch (e) {
      return `Cannot check answer "${value}": ${(e as Error).message}`;
    }
  }
  return missing(ref, findingExists(root, value));
}

/** Parses and checks that the target exists; the reason says how to fix it. */
export function resolveSourceRef(root: string, text: string | undefined): SourceResult {
  const ref = parseSourceRef(text);
  if (!ref) return { ok: false, reason: `Bad source "${text ?? ''}". ${SOURCE_HELP}` };
  const reason = refusalFor(root, ref);
  return reason ? { ok: false, reason } : { ok: true, ref };
}

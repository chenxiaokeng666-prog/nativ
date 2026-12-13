import fs from 'node:fs';
import path from 'node:path';
import { withFileLockSync, writeJsonAtomicSync } from '../lock-manager.js';
import { deciderLabel, deciderVia, personFromBy, type Decider } from '../decider.js';
import {
  codeStylePath,
  gitOutput,
  loadCodeStyle,
  STALE_COMMITS,
  STYLE_RULES,
  type CodeStyleFile,
  type StyleDecision,
  type Staleness,
} from '../../modules/guards/index.js';

export { codeStylePath, validateCodeStyle, loadCodeStyle } from '../../modules/guards/index.js';

export function saveCodeStyle(root: string, file: CodeStyleFile): void {
  const target = codeStylePath(root);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  withFileLockSync(target, () => writeJsonAtomicSync(target, file));
}

/** A fresh scan on top of the saved file: decisions and patterns survive, evidence is refreshed. */
export function mergeScan(prev: CodeStyleFile | null, scan: CodeStyleFile): CodeStyleFile {
  const decisions: StyleDecision[] = scan.decisions.map((d) => {
    const old = prev?.decisions.find((p) => p.rule === d.rule);
    if (!old) return d;
    const { status, decidedAt, decider, decidedVia, decidedBy, review } = old;
    return { ...d, status, decidedAt, decider, decidedVia, decidedBy, review };
  });
  for (const old of prev?.decisions ?? []) {
    const decided = old.status !== 'pending';
    if (decided && !decisions.some((d) => d.rule === old.rule)) {
      decisions.push({ ...old, evidence: { count: 0, files: [] } });
    }
  }
  return { ...scan, decisions, patterns: prev?.patterns ?? scan.patterns };
}

/** Null outside git or without a scanned commit; otherwise how far the scan is behind HEAD. */
export function styleStaleness(root: string, style: CodeStyleFile): Staleness | null {
  const commit = style.scannedAt?.commit;
  if (!commit || gitOutput(root, ['rev-parse', '--git-dir']) === null) return null;
  const known = gitOutput(root, ['cat-file', '-e', `${commit}^{commit}`]) !== null;
  const ancestor = known && gitOutput(root, ['merge-base', '--is-ancestor', commit, 'HEAD']) !== null;
  if (!ancestor) return { behind: 0, gone: true, stale: true };
  const count = gitOutput(root, ['rev-list', '--count', `${commit}..HEAD`]);
  if (count === null) return { behind: 0, gone: true, stale: true };
  const behind = Number(count.trim());
  return { behind, gone: false, stale: behind >= STALE_COMMITS };
}

/** Throws a plain error unless the choice is "nativ" or "codebase". */
export function assertFollowChoice(follow: string): asserts follow is 'nativ' | 'codebase' {
  if (follow === 'nativ' || follow === 'codebase') return;
  throw new Error(`Choice must be "nativ" or "codebase", found "${follow}".`);
}

/** Settles one conflict rule under the store lock; a string is a person's name from an older caller. */
export function decideStyleRule(root: string, rule: string, follow: string, decider?: Decider | string): CodeStyleFile {
  if (!STYLE_RULES.some((r) => r.id === rule)) throw new Error(`Unknown rule "${rule}".`);
  assertFollowChoice(follow);
  const target = codeStylePath(root);
  return withFileLockSync(target, () => {
    const file = loadCodeStyle(root).file;
    const found = file?.decisions.find((d) => d.rule === rule);
    if (!file || !found) throw new Error(`No decision recorded for rule "${rule}"; run nativ style scan.`);
    const who = typeof decider === 'string' ? personFromBy(decider) : decider;
    if (who && who.kind !== 'person' && found.review?.held) {
      throw new Error(`Rule "${rule}" is held for the owner; only a person may decide it.`);
    }
    found.status = follow;
    found.decidedAt = new Date().toISOString().slice(0, 10);
    delete found.decider;
    delete found.decidedVia;
    delete found.decidedBy;
    if (who) {
      found.decider = who;
      found.decidedBy = deciderLabel(who);
      found.decidedVia = deciderVia(who);
    }
    writeJsonAtomicSync(target, file);
    return file;
  });
}

type Doc = Record<string, any>;

function readDocLoose(file: string): Doc | null {
  try {
    const text = fs.readFileSync(file, 'utf8');
    // Windows editors may write a byte-order mark.
    const doc = JSON.parse(text.replace(/^﻿/, '')) as Doc;
    return doc && typeof doc === 'object' ? doc : null;
  } catch {
    return null;
  }
}

/**
 * Review undo of a style decision: refuses when it was settled again since `applied`, then
 * `reset` puts it back to pending. Returns a refusal sentence, or null when written.
 */
export function undoStyle(
  root: string,
  rule: string,
  applied: string | undefined,
  reset: (rec: Doc) => void,
): string | null {
  const file = codeStylePath(root);
  return withFileLockSync(file, () => {
    const doc = readDocLoose(file);
    if (!doc || !Array.isArray(doc.decisions)) return `${path.basename(file)} cannot be read, so nothing was changed.`;
    const rec = doc.decisions.find((r: Doc) => r?.rule === rule);
    if (!rec) return `No style decision for ${rule}.`;
    if (applied && rec.status !== applied) return `${rule} was settled again since.`;
    reset(rec);
    writeJsonAtomicSync(file, { ...doc, updatedAt: new Date().toISOString() });
    return null;
  });
}

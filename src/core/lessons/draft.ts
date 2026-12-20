import { listLearnings, proposeLearning, type Learning } from '../learnings.js';
import { redactSecrets } from '../../modules/state/index.js';
import { overThreshold, type Candidate, type CandidateStore } from './candidates.js';
import { routeCandidate, type FilesOf } from './route.js';

const MAX_DRAFT = 300;

/** One model call: prompt in, text out. */
export type Complete = (prompt: string) => Promise<string>;

export interface DraftDeps {
  root: string;
  complete: Complete;
  filesOf: FilesOf;
  /** Task notes and PM answers for the evidence tasks. */
  notesOf?: (taskId: string) => string;
}

function packet(c: Candidate, deps: DraftDeps): string {
  const tasks = [...new Set(c.evidence.map((e) => e.taskId))];
  const lines = tasks.map((t) => `${t}: ${deps.notesOf?.(t) ?? ''} files: ${deps.filesOf(t).join(', ')}`);
  const head = `Fingerprint ${c.fingerprint}, kind ${c.kind}, area ${c.area}, codes ${c.codes.join(' ')}`;
  const ask = `Write one lesson of at most ${MAX_DRAFT} characters for future workers.`;
  return redactSecrets([ask, head, ...lines].join('\n'));
}

async function draftOne(c: Candidate, deps: DraftDeps): Promise<Learning> {
  const text = await deps.complete(packet(c, deps));
  const insight = text.trim().replace(/\s+/g, ' ').slice(0, MAX_DRAFT);
  return proposeLearning(deps.root, {
    insight,
    role: c.role || undefined,
    files: c.area ? [c.area] : undefined,
    source: 'suggested',
    candidateId: c.id,
    evidence: c.evidence.map((e) => ({ taskId: e.taskId, eventId: e.eventId })),
  });
}

/** Drafts one learning per lesson-routed candidate over the threshold; marks them drafted. */
export async function draftLessons(store: CandidateStore, deps: DraftDeps): Promise<CandidateStore> {
  const ids = new Map<string, string>();
  const existing = new Map<string, string>();
  for (const l of listLearnings(deps.root)) {
    const live = l.status === 'proposed' || l.status === 'approved';
    if (live && l.candidateId) existing.set(l.candidateId, l.id);
  }
  for (const c of overThreshold(store)) {
    if (routeCandidate(c, deps.filesOf).route !== 'lesson') continue;
    const known = existing.get(c.id);
    if (known) {
      ids.set(c.id, known);
      continue;
    }
    ids.set(c.id, (await draftOne(c, deps)).id);
  }
  const candidates = store.candidates.map((c) =>
    ids.has(c.id) ? { ...c, status: 'drafted' as const, learningId: ids.get(c.id) } : c);
  return { ...store, candidates };
}

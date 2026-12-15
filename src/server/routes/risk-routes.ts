// GET /api/pipeline/risk: the files of tasks or milestones ranked by risk, for the Review page.
// Read-only: the same ranking as `nativ risk`, built from the evidence pack.
import { buildEvidence, RISK_FORMAT_VERSION, type RiskFile, type RiskSummary } from '../../modules/app/index.js';
import { HttpError } from '../http-utils.js';
import { readPlan } from '../plan-utils.js';

const MAX_IDS = 50;
const ID_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;
const REF_PATTERN = /^(?!-)[A-Za-z0-9._/~^-]{1,200}$/;

export interface RiskBody {
  version: typeof RISK_FORMAT_VERSION;
  /** The task or milestone ids ranked; empty when there was nothing to rank. */
  ids: string[];
  base: string | null;
  /** Tasks the ranking covers, with their status, so the page can name them. */
  tasks: Array<{ id: string; title: string; status: string }>;
  summary: RiskSummary;
  files: RiskFile[];
  /** Why the list is empty, when it is. */
  note: string | null;
  generatedAt: string;
}

const empty = (ids: string[], base: string | null, note: string): RiskBody => ({
  version: RISK_FORMAT_VERSION, ids, base, tasks: [], summary: { high: 0, medium: 0, low: 0 }, files: [], note,
  generatedAt: new Date().toISOString(),
});

function parseIds(raw: string | null): string[] | null {
  if (raw === null || !raw.trim()) return null;
  const ids = [...new Set(raw.split(',').map((s) => s.trim()).filter(Boolean))];
  if (ids.length > MAX_IDS) throw new HttpError(400, 'VALIDATION_ERROR', `"ids" takes at most ${MAX_IDS} ids`);
  for (const id of ids) {
    if (!ID_PATTERN.test(id)) throw new HttpError(400, 'VALIDATION_ERROR', `"${id}" is not a task or milestone id`);
  }
  return ids;
}

/** Ranks the given ids, or the active milestone when none are given. */
export async function handleRisk(root: string, params: URLSearchParams): Promise<RiskBody> {
  const base = params.get('base')?.trim() || null;
  if (base !== null && !REF_PATTERN.test(base)) throw new HttpError(400, 'VALIDATION_ERROR', '"base" is not a git ref');
  let ids = parseIds(params.get('ids'));
  if (!ids) {
    const active = readPlan(root)?.activeMilestoneId;
    if (!active) return empty([], base, 'No active milestone, so there is no work to rank.');
    ids = [active];
  }
  const res = await buildEvidence({ dir: root, ids, base: base ?? undefined });
  if (!res.ok) {
    if (res.code === 'no_plan' || res.code === 'empty') return empty(ids, base, res.reason);
    throw new HttpError(400, res.code === 'bad_base' ? 'BAD_BASE' : 'VALIDATION_ERROR', res.reason);
  }
  const { pack } = res;
  return {
    version: RISK_FORMAT_VERSION, ids, base,
    tasks: pack.tasks.map((t) => ({ id: t.id, title: t.title, status: t.status })),
    summary: pack.risk.summary, files: pack.risk.files,
    note: pack.risk.files.length ? null : 'The tasks have no changed files to rank yet.',
    generatedAt: pack.generatedAt,
  };
}

import fs from 'node:fs';
import path from 'node:path';
import { resolveState } from '../../modules/state/index.js';
import type { Judgement } from './judge.js';

/**
 * nativ · Human ratings (design section 14, Calibration). A human scores finished tasks 1 to 5;
 * the scores are compared with the judge's to show how far the judge can be trusted.
 */

export interface Rating {
  taskId: string;
  score: number;
  note?: string;
  at: string;
}

export interface Calibration {
  pairs: number;
  meanAbsDiff: number | null;
  rankCorrelation: number | null;
  calibrated: boolean;
}

/** Below this many ratings the judge is marked uncalibrated. */
export const MIN_RATINGS = 10;

export const ratingsPath = (root: string): string =>
  path.join(resolveState(root).stateDir, 'ratings.json');

export function loadRatings(root: string): Rating[] {
  const file = ratingsPath(root);
  if (!fs.existsSync(file)) return [];
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as { ratings?: unknown };
  const list = parsed?.ratings;
  if (!Array.isArray(list) || !list.every(isRating)) {
    throw new Error(`${file} is not a valid ratings file: expected { "ratings": [...] }`);
  }
  return list;
}

function isRating(r: unknown): r is Rating {
  const x = r as Partial<Rating> | null;
  return typeof x?.taskId === 'string' && typeof x.score === 'number' && typeof x.at === 'string';
}

export function addRating(root: string, taskId: string, score: number, note?: string): Rating {
  if (!Number.isInteger(score) || score < 1 || score > 5) {
    throw new Error('A rating is a whole number from 1 to 5');
  }
  const rating: Rating = { taskId, score, at: new Date().toISOString() };
  if (note) rating.note = note;
  const kept = loadRatings(root).filter((r) => r.taskId !== taskId);
  const file = ratingsPath(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ ratings: [...kept, rating] }, null, 2));
  return rating;
}

// Average rank for ties, so equal scores do not break the correlation.
function ranks(values: number[]): number[] {
  const order = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const out: number[] = new Array(values.length);
  let start = 0;
  while (start < order.length) {
    let end = start;
    while (end + 1 < order.length && order[end + 1].v === order[start].v) end++;
    for (let k = start; k <= end; k++) out[order[k].i] = (start + end) / 2 + 1;
    start = end + 1;
  }
  return out;
}

function pearson(a: number[], b: number[]): number | null {
  const n = a.length;
  if (n < 2) return null;
  const meanA = a.reduce((s, x) => s + x, 0) / n;
  const meanB = b.reduce((s, x) => s + x, 0) / n;
  let cov = 0;
  let varA = 0;
  let varB = 0;
  for (let i = 0; i < n; i++) {
    cov += (a[i] - meanA) * (b[i] - meanB);
    varA += (a[i] - meanA) ** 2;
    varB += (b[i] - meanB) ** 2;
  }
  if (varA === 0 || varB === 0) return null;
  return cov / Math.sqrt(varA * varB);
}

export function calibration(ratings: Rating[], judgements: Judgement[]): Calibration {
  const judged = new Map<string, number>();
  for (const j of judgements) {
    if (j.status === 'judged' && typeof j.score === 'number') judged.set(j.taskId, j.score);
  }
  const paired = ratings.filter((r) => judged.has(r.taskId));
  const human = paired.map((r) => r.score);
  const model = paired.map((r) => judged.get(r.taskId) as number);
  const diffs = human.map((h, i) => Math.abs(h - model[i]));
  const meanAbsDiff = diffs.length ? diffs.reduce((s, d) => s + d, 0) / diffs.length : null;
  return {
    pairs: paired.length,
    meanAbsDiff,
    rankCorrelation: pearson(ranks(human), ranks(model)),
    calibrated: paired.length >= MIN_RATINGS,
  };
}

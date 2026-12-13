export interface Pickable {
  targetFiles: string[];
}

export type Clash<T extends Pickable> = (a: T, b: T) => boolean;

/** Picks up to limit candidates, in order, that clash with no busy task and no earlier pick. */
export function pickDisjoint<T extends Pickable>(
  candidates: T[],
  busy: T[],
  limit: number,
  clash: Clash<T>,
): T[] {
  const picked: T[] = [];
  for (const task of candidates) {
    if (picked.length >= limit) break;
    if (busy.some((b) => clash(task, b))) continue;
    if (picked.some((p) => clash(task, p))) continue;
    picked.push(task);
  }
  return picked;
}

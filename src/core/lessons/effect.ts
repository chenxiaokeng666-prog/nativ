// Delivery record and effect of a suggested lesson; see easy-adoption design, lessons "Effect".
export const MIN_DELIVERIES = 10;
export const STALE_DAYS = 60;
const DAY = 86400000;

export interface LessonEffect {
  deliveries: number;
  firstTryWith: number;
  firstTryBaseline: number;
  decidedAt: string;
  lastDeliveredAt?: string;
}

export function newEffect(baseline: number, decidedAt: string): LessonEffect {
  return { deliveries: 0, firstTryWith: 0, firstTryBaseline: baseline, decidedAt };
}

/** Count one delivery; `firstTryWith` is the running first-try rate of tasks that got the lesson. */
export function recordDelivery(e: LessonEffect, firstTry: boolean | null, at: string): LessonEffect {
  const passed = e.firstTryWith * e.deliveries + (firstTry ? 1 : 0);
  const deliveries = e.deliveries + 1;
  return { ...e, deliveries, firstTryWith: passed / deliveries, lastDeliveredAt: at };
}

export type ExpireReason = 'no-gain' | 'stale';

export function expireReason(e: LessonEffect, now: number): ExpireReason | null {
  const last = Date.parse(e.lastDeliveredAt ?? e.decidedAt);
  if (now - last > STALE_DAYS * DAY) return 'stale';
  if (e.deliveries >= MIN_DELIVERIES && e.firstTryWith <= e.firstTryBaseline) return 'no-gain';
  return null;
}

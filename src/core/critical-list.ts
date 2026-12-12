// The only things that reach the owner. Changed by a human edit, never at run time.
export const CRITICAL_ITEMS: readonly string[] = Object.freeze([
  'changing the agreed goals: a new or dropped milestone, or work outside the goals',
  'destructive database changes ([DROPPED], [DESTRUCTIVE], db sync)',
  'a credential or a new connection',
  'loosening a guardrail, including a weaker check command',
  'a task blocked after three failed attempts, or a milestone check that failed twice',
  'publishing a release',
  'deleting state (forget, migrate --remove-old)',
  'undoing a decision, or restoring the PM approval rights after a suspension',
  'a proposal the PM marks risk: high',
]);

// Returns the item text for a card; a card with no valid item is refused.
export function requireCriticalItem(n: unknown): string {
  const valid = Number.isInteger(n) && (n as number) >= 1 && (n as number) <= CRITICAL_ITEMS.length;
  if (!valid) {
    throw new Error(`A decision card must name a critical item from 1 to ${CRITICAL_ITEMS.length}.`);
  }
  return CRITICAL_ITEMS[(n as number) - 1];
}

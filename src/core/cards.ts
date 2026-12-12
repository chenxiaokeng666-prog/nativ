import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { requireCriticalItem, resolveState, statePath } from '../modules/state/index.js';

export interface DecisionCard {
  id: string;
  item: number;
  itemText: string;
  reason: string;
  openedAt: string;
}

export function readCards(file: string): DecisionCard[] {
  if (!fs.existsSync(file)) return [];
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(parsed?.cards)) throw new Error(`Invalid cards file: ${file}`);
  return parsed.cards;
}

/** The one writer of the cards file: appends a card for a critical item. */
export function appendCard(root: string, item: number, reason: string): DecisionCard {
  const file = statePath(resolveState(root), 'cards');
  const card: DecisionCard = {
    id: crypto.randomUUID(), item, itemText: requireCriticalItem(item), reason,
    openedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ cards: [...readCards(file), card] }, null, 2));
  return card;
}

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { requireCriticalItem, resolveState, statePath } from '../modules/state/index.js';
import { consumeGrant, credentialStoreKey, notifyHuman } from '../modules/guards/index.js';
import type { KeyProvider } from '../modules/guards/index.js';
import { getPlanPath } from './task/task-common.js';

const MAX_REASON = 300;

export interface CardOpenOptions {
  item?: unknown;
  reason?: string;
  dir?: string;
}

export interface CardOpenDeps {
  keyProvider?: KeyProvider;
  /** The words after `card open`, as the grant was minted for them. */
  args?: string;
  notify?: typeof notifyHuman;
}

export interface DecisionCard {
  id: string;
  item: number;
  itemText: string;
  reason: string;
  openedAt: string;
}

function argsAfterOpen(): string {
  const argv = process.argv.slice(2);
  return argv.slice(argv.indexOf('open') + 1).join(' ');
}

function readCards(file: string): DecisionCard[] {
  if (!fs.existsSync(file)) return [];
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(parsed?.cards)) throw new Error(`Invalid cards file: ${file}`);
  return parsed.cards;
}

function writeCards(file: string, cards: DecisionCard[]): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ cards }, null, 2));
}

function fail(message: string): null {
  console.error(pc.red(`\n✖ ${message}\n`));
  return null;
}

/** The PM opens a decision card that names a critical item; needs a grant. */
export async function runCardOpen(options: CardOpenOptions, deps: CardOpenDeps = {}) {
  const { targetDir } = getPlanPath(options.dir);
  const state = resolveState(targetDir);
  const verdict = consumeGrant({
    dir: statePath(state, 'grants'), verb: 'card open', args: deps.args ?? argsAfterOpen(),
    keyProvider: deps.keyProvider ?? credentialStoreKey,
  });
  if (!verdict.ok) return fail(verdict.reason);

  let itemText: string;
  try {
    itemText = requireCriticalItem(options.item);
  } catch (err) {
    return fail((err as Error).message);
  }
  const reason = (options.reason ?? '').trim();
  if (!reason || reason.length > MAX_REASON) {
    return fail(`The reason is required and at most ${MAX_REASON} characters.`);
  }

  const card: DecisionCard = {
    id: crypto.randomUUID(), item: options.item as number, itemText, reason,
    openedAt: new Date().toISOString(),
  };
  const file = statePath(state, 'cards');
  writeCards(file, [...readCards(file), card]);
  await (deps.notify ?? notifyHuman)(targetDir, {
    event: 'human_decision', taskId: `card-${card.id}`, summary: `${itemText}: ${reason}`,
  });
  console.log(pc.green(`\n✔ Decision card opened for critical item ${card.item}.\n`));
  return card;
}

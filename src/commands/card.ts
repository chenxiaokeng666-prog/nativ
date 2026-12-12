import pc from 'picocolors';
import { requireCriticalItem, resolveState, statePath } from '../modules/state/index.js';
import { appendCard, consumeGrant, credentialStoreKey, notifyHuman } from '../modules/guards/index.js';
import type { DecisionCard, KeyProvider } from '../modules/guards/index.js';
import { emitWaitEvent } from '../modules/app/index.js';
import { getPlanPath } from './task/task-common.js';

const MAX_REASON = 300;

export interface CardOpenOptions {
  item?: unknown;
  reason?: string;
  /** Proposal id the card waits on; with task it opens a decision wait. */
  proposal?: string;
  task?: string;
  dir?: string;
}

export interface CardOpenDeps {
  keyProvider?: KeyProvider;
  /** The words after `card open`, as the grant was minted for them. */
  args?: string;
  notify?: typeof notifyHuman;
}

export type { DecisionCard };

function argsAfterOpen(): string {
  const argv = process.argv.slice(2);
  return argv.slice(argv.indexOf('open') + 1).join(' ');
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

  const card = appendCard(targetDir, options.item as number, reason);
  // Only a card linked to a proposal and a task can pair with a close.
  if (options.proposal && options.task) {
    emitWaitEvent(targetDir, options.task, 'decision', 'open', options.proposal);
  }
  await (deps.notify ?? notifyHuman)(targetDir, {
    event: 'human_decision', taskId: `card-${card.id}`, summary: `${itemText}: ${reason}`,
  });
  console.log(pc.green(`\n✔ Decision card opened for critical item ${card.item}.\n`));
  return card;
}

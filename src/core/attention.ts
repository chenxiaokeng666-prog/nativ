import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { resolveState, statePath } from '../modules/state/index.js';

export type AttentionKind = 'provider_auth' | 'locked_model';
export type AttentionActionId = 'sign_in' | 'move_provider' | 'use_fallback';

export interface AttentionAction {
  id: AttentionActionId;
  label: string;
  recommended: boolean;
}

export interface AttentionCard {
  id: string;
  kind: AttentionKind;
  provider: string | null;
  model: string | null;
  roles: string[];
  runIds: string[];
  taskIds: string[];
  message: string;
  actions: AttentionAction[];
  raisedAt: string;
  resolvedAt: string | null;
}

export type RaiseInput = Omit<
  AttentionCard,
  'id' | 'raisedAt' | 'resolvedAt' | 'roles' | 'runIds' | 'taskIds' | 'provider' | 'model'
> &
  Partial<Pick<AttentionCard, 'provider' | 'model' | 'roles' | 'runIds' | 'taskIds'>>;

function attentionFile(root: string): string {
  return statePath(resolveState(root), 'attention');
}

function readCards(root: string): AttentionCard[] {
  const file = attentionFile(root);
  if (!fs.existsSync(file)) return [];
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(parsed?.cards)) throw new Error(`Invalid attention file: ${file}`);
  return parsed.cards;
}

function writeCards(root: string, cards: AttentionCard[]): void {
  const file = attentionFile(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ cards }, null, 2));
  fs.renameSync(tmp, file);
}

function union(a: string[], b: string[]): string[] {
  return [...new Set([...a, ...b])];
}

// provider_auth is one per provider; locked_model is one per role and model.
function sameCause(card: AttentionCard, input: RaiseInput): boolean {
  if (card.kind !== input.kind) return false;
  if (input.kind === 'provider_auth') return card.provider === (input.provider ?? null);
  const sameModel = card.model === (input.model ?? null);
  const sameRoles = (input.roles ?? []).every((r) => card.roles.includes(r));
  return sameModel && sameRoles;
}

export function raiseCard(root: string, input: RaiseInput): AttentionCard {
  const cards = readCards(root);
  const open = cards.find((c) => !c.resolvedAt && sameCause(c, input));
  if (open) {
    open.roles = union(open.roles, input.roles ?? []);
    open.runIds = union(open.runIds, input.runIds ?? []);
    open.taskIds = union(open.taskIds, input.taskIds ?? []);
    open.message = input.message;
    open.actions = input.actions;
    writeCards(root, cards);
    return open;
  }
  const card: AttentionCard = {
    id: `att-${crypto.randomUUID().slice(0, 8)}`,
    kind: input.kind,
    provider: input.provider ?? null,
    model: input.model ?? null,
    roles: input.roles ?? [],
    runIds: input.runIds ?? [],
    taskIds: input.taskIds ?? [],
    message: input.message,
    actions: input.actions,
    raisedAt: new Date().toISOString(),
    resolvedAt: null,
  };
  writeCards(root, [...cards, card]);
  return card;
}

export function resolveCard(root: string, id: string): AttentionCard {
  const cards = readCards(root);
  const card = cards.find((c) => c.id === id);
  if (!card) throw new Error(`No attention card: ${id}`);
  if (!card.resolvedAt) card.resolvedAt = new Date().toISOString();
  writeCards(root, cards);
  return card;
}

export function listCards(root: string, includeResolved = false): AttentionCard[] {
  const cards = readCards(root);
  return includeResolved ? cards : cards.filter((c) => !c.resolvedAt);
}

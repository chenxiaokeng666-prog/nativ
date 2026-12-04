import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { appendEvent } from './activity/event-log.js';
import { EVENT_LOG_VERSION } from './activity/event-types.js';

export const MAX_INBOX_TEXT = 2000;
export type InboxVia = 'runner' | 'hook' | 'mcp' | 'task-cli';

export interface InboxMessage {
  id: string;
  at: string;
  from: 'owner';
  text: string;
  deliveredAt: string | null;
  deliveredStep: number | null;
  via: InboxVia | null;
}

const LOCK_WAIT_MS = 5000;
const STALE_LOCK_MS = 10000;

function inboxFile(root: string, agentKey: string): string {
  const safe = agentKey.replace(/[^A-Za-z0-9._-]/g, '_');
  return path.join(root, '.nativ', 'inbox', `${safe}.json`);
}

function sleepMs(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function removeStaleLock(lock: string): void {
  const age = Date.now() - fs.statSync(lock).mtimeMs;
  if (age > STALE_LOCK_MS) fs.rmSync(lock, { recursive: true, force: true });
}

// A directory lock keeps writers in separate processes from losing updates.
function withLock<T>(file: string, work: () => T): T {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const lock = `${file}.lock`;
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      fs.mkdirSync(lock);
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
      if (Date.now() > deadline) throw new Error(`Inbox is locked: ${lock}`);
      try {
        removeStaleLock(lock);
      } catch (statErr) {
        if ((statErr as NodeJS.ErrnoException).code !== 'ENOENT') throw statErr;
      }
      sleepMs(10);
    }
  }
  try {
    return work();
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
}

function readAll(file: string): InboxMessage[] {
  if (!fs.existsSync(file)) return [];
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(parsed)) throw new Error(`Inbox file is not a list: ${file}`);
  return parsed as InboxMessage[];
}

function writeAll(file: string, messages: InboxMessage[]): void {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(messages, null, 2));
  fs.renameSync(tmp, file);
}

export function postMessage(root: string, agentKey: string, text: string): InboxMessage {
  if (typeof text !== 'string' || text.trim() === '') throw new Error('Message text is empty');
  if (text.length > MAX_INBOX_TEXT) {
    throw new Error(`Message is over ${MAX_INBOX_TEXT} characters`);
  }
  const message: InboxMessage = {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    from: 'owner',
    text,
    deliveredAt: null,
    deliveredStep: null,
    via: null,
  };
  const file = inboxFile(root, agentKey);
  withLock(file, () => writeAll(file, [...readAll(file), message]));
  return message;
}

export function listMessages(root: string, agentKey: string): InboxMessage[] {
  return readAll(inboxFile(root, agentKey));
}

export function pendingMessages(root: string, agentKey: string): InboxMessage[] {
  return listMessages(root, agentKey).filter((m) => m.deliveredAt === null);
}

export function markDelivered(
  root: string,
  agentKey: string,
  id: string,
  step: number,
  via: InboxVia,
): InboxMessage {
  const file = inboxFile(root, agentKey);
  let first = false;
  const result = withLock(file, () => {
    const messages = readAll(file);
    const found = messages.find((m) => m.id === id);
    if (!found) throw new Error(`No inbox message ${id}`);
    if (found.deliveredAt === null) {
      first = true;
      found.deliveredAt = new Date().toISOString();
      found.deliveredStep = step;
      found.via = via;
      writeAll(file, messages);
    }
    return found;
  });
  if (first) recordOwnerEvent(root, agentKey, id, step, via);
  return result;
}

// One owner event per delivered message, whichever route delivered it.
function recordOwnerEvent(root: string, key: string, id: string, step: number, via: InboxVia): void {
  appendEvent(root, {
    v: EVENT_LOG_VERSION,
    at: new Date().toISOString(),
    src: 'cli',
    lane: { id: key },
    kind: 'owner',
    data: { messageId: id, via, step },
  });
}

// Inbox keys of sub-agent lanes (s:<session>/a:<agent>) that name this agent.
export function laneKeysForAgent(root: string, agent: string): string[] {
  const dir = path.join(root, '.nativ', 'inbox');
  if (!fs.existsSync(dir)) return [];
  const suffix = `_a_${agent.replace(/[^A-Za-z0-9._-]/g, '_')}.json`;
  return fs
    .readdirSync(dir)
    .filter((name) => name.startsWith('s_') && name.endsWith(suffix))
    .map((name) => name.slice(0, -'.json'.length));
}

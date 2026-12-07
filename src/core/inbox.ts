import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { appendEvent } from './activity/event-log.js';
import { EVENT_LOG_VERSION } from './activity/event-types.js';
import { resolveState, statePath } from '../modules/state/index.js';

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

interface InboxFile {
  key: string;
  messages: InboxMessage[];
}

function sanitize(agentKey: string): string {
  return agentKey.replace(/[^A-Za-z0-9._-]/g, '_');
}

// The hash keeps keys apart when their sanitized names collide.
function inboxFile(root: string, agentKey: string): string {
  const dir = statePath(resolveState(root), 'inboxDir');
  const hash = crypto.createHash('sha256').update(agentKey).digest('hex').slice(0, 8);
  return path.join(dir, `${sanitize(agentKey)}-${hash}.json`);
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

// Null for a file that is unreadable or not shaped {key, messages}.
function readFileData(file: string): InboxFile | null {
  let parsed: Partial<InboxFile> | null;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed.key !== 'string' || !Array.isArray(parsed.messages)) return null;
  return parsed as InboxFile;
}

function readAll(file: string): InboxMessage[] {
  return readFileData(file)?.messages ?? [];
}

// For writers: a missing file is empty; any other failure throws so nothing is overwritten.
function readForWrite(file: string): InboxMessage[] {
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw new Error(`Cannot read inbox file ${file}: ${(err as Error).message}`);
  }
  let parsed: Partial<InboxFile> | null;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Cannot parse inbox file ${file}: ${(err as Error).message}`);
  }
  if (!parsed || typeof parsed.key !== 'string' || !Array.isArray(parsed.messages)) {
    throw new Error(`Inbox file ${file} is not shaped {key, messages}`);
  }
  return parsed.messages;
}

function writeAll(file: string, key: string, messages: InboxMessage[]): void {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ key, messages }, null, 2));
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
  withLock(file, () => writeAll(file, agentKey, [...readForWrite(file), message]));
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
    const messages = readForWrite(file);
    const found = messages.find((m) => m.id === id);
    if (!found) throw new Error(`No inbox message ${id}`);
    if (found.deliveredAt === null) {
      first = true;
      found.deliveredAt = new Date().toISOString();
      found.deliveredStep = step;
      found.via = via;
      writeAll(file, agentKey, messages);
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

function laneAgent(key: string): string | null {
  const match = /^s:.+?\/a:(.+)$/.exec(key);
  return match ? match[1] : null;
}

// Inbox keys of sub-agent lanes (s:<session>/a:<agent>) that name this agent.
export function laneKeysForAgent(root: string, agent: string): string[] {
  const dir = statePath(resolveState(root), 'inboxDir');
  if (!fs.existsSync(dir)) return [];
  const keys: string[] = [];
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.json')) continue;
    const key = readFileData(path.join(dir, name))?.key;
    if (key !== undefined && laneAgent(key) === agent) keys.push(key);
  }
  return keys;
}

export const INBOX_FALLBACK_STEP = 0;

// A Studio run uses its run id; any other session uses its agent id.
export function inboxAgentKey(agent?: string): string {
  const runId = process.env.NATIV_RUN_ID;
  if (runId) return `run:${runId}`;
  return agent || process.env.NATIV_AGENT_ID || 'terminal'; // nativ-allow-fallback
}

// Also read lane inboxes that name this agent; the hook may have delivered them already.
function inboxKeys(root: string, key: string): string[] {
  if (key.startsWith('run:')) return [key];
  return [key, ...laneKeysForAgent(root, key)];
}

/** Return the pending owner messages as framed text and mark each delivered. */
export function takeInboxMessages(root: string, key: string, via: InboxVia): string[] {
  const lines: string[] = [];
  for (const inboxKey of inboxKeys(root, key)) {
    for (const message of pendingMessages(root, inboxKey)) {
      markDelivered(root, inboxKey, message.id, INBOX_FALLBACK_STEP, via);
      lines.push(`Message from the owner (sent ${message.at}): ${message.text}`);
    }
  }
  return lines;
}

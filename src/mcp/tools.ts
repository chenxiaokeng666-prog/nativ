import { laneKeysForAgent, markDelivered, pendingMessages, type InboxVia } from '../core/inbox.js';

export { ESCALATION_TYPES, createMcpServer, startMcpServer } from './server.js';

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

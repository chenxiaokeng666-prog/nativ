import { listMessages, postMessage, MAX_INBOX_TEXT } from '../../core/inbox.js';
import { HttpError } from '../http-utils.js';

function agentOf(value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HttpError(400, 'VALIDATION_ERROR', 'agent is required');
  }
  return value;
}

/** GET /api/pipeline/inbox?agent=: messages with delivery state; read-only. */
export function handleInbox(root: string, params: URLSearchParams) {
  const agent = agentOf(params.get('agent'));
  const messages = listMessages(root, agent);
  // The latest step any message reached stands in for the agent's current step.
  const agentStep = Math.max(0, ...messages.map((m) => m.deliveredStep ?? 0));
  return { ok: true, messages, agentStep };
}

/** POST /api/pipeline/inbox: queue an owner message for one agent. */
export function handleInboxSend(root: string, body: Record<string, unknown>) {
  const agent = agentOf(body.agent);
  const text = body.text;
  if (typeof text !== 'string' || text.trim() === '' || text.length > MAX_INBOX_TEXT) {
    throw new HttpError(400, 'VALIDATION_ERROR', `text must be 1 to ${MAX_INBOX_TEXT} characters`);
  }
  return { ok: true, message: postMessage(root, agent, text) };
}

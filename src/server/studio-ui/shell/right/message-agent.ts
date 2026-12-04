import type { InboxMessage } from '../../../../core/inbox.js';
import { esc } from './escape.js';

export interface AgentChip {
  key: string;
  label: string;
}

export interface ThreadMessage extends InboxMessage {
  sending?: boolean;
}

export interface MessageAgentProps {
  agents: AgentChip[];
  selected: string;
  messages: ThreadMessage[];
  agentStep: number;
  hasKey: boolean;
  error?: string;
}

export type PostFn = (agent: string, text: string) => Promise<InboxMessage>;

function chipHtml(chip: AgentChip, selected: string): string {
  const pressed = chip.key === selected;
  return `<button type="button" class="chip" data-agent="${esc(chip.key)}"`
    + ` aria-pressed="${pressed}">${esc(chip.label)}</button>`;
}

function bubbleHtml(m: ThreadMessage): string {
  const state = m.sending ? ' <span class="muted">Sending...</span>' : '';
  return `<div class="bubble owner" data-id="${esc(m.id)}">${esc(m.text)}${state}</div>`;
}

function deliveryLine(messages: ThreadMessage[], agentStep: number): string {
  const sent = messages.filter((m) => !m.sending);
  if (sent.length === 0) return '';
  const last = sent[sent.length - 1];
  const text = last.deliveredAt
    ? `Delivered at step ${last.deliveredStep ?? agentStep}`
    : "Waiting: hasn't checked in";
  return `<div class="delivery muted">${esc(text)}</div>`;
}

function inputHtml(props: MessageAgentProps): string {
  if (!props.hasKey) return '<p class="muted">Sign in to the session to send messages.</p>';
  const label = props.agents.find((a) => a.key === props.selected)?.label ?? props.selected;
  return `<form class="msg-form"><label for="msg-input">Message to ${esc(label)}</label>`
    + '<input id="msg-input" name="text" maxlength="2000"'
    + ' placeholder="Ask or steer this agent...">'
    + '<button type="submit" class="btn primary" aria-label="Send message">Send</button></form>';
}

export function messageAgentHtml(props: MessageAgentProps): string {
  const chips = props.agents.map((a) => chipHtml(a, props.selected)).join('');
  const thread = props.messages.map(bubbleHtml).join('');
  const error = props.error ? `<p class="bad" role="alert">${esc(props.error)}</p>` : '';
  return '<section class="message-agent"><h3>Message an agent</h3>'
    + `<div class="chips">${chips}</div><div class="thread">${thread}</div>`
    + `${deliveryLine(props.messages, props.agentStep)}${error}${inputHtml(props)}</section>`;
}

/** Show the text at once as sending; swap in the saved message, or roll back on failure. */
export async function sendWithRollback(
  props: MessageAgentProps,
  text: string,
  post: PostFn,
  render: (next: MessageAgentProps) => void,
): Promise<MessageAgentProps> {
  const draft: ThreadMessage = {
    id: `draft-${Date.now()}`, at: '', from: 'owner', text,
    deliveredAt: null, deliveredStep: null, via: null, sending: true,
  };
  render({ ...props, error: undefined, messages: [...props.messages, draft] });
  try {
    const saved = await post(props.selected, text);
    const done = { ...props, error: undefined, messages: [...props.messages, saved] };
    render(done);
    return done;
  } catch (err) {
    const failed = { ...props, error: `Not sent: ${(err as Error).message}` };
    render(failed);
    return failed;
  }
}

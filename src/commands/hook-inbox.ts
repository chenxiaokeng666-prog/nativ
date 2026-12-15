import { readEvents } from '../core/activity/event-log.js';
import { markDelivered, pendingMessages, type InboxMessage } from '../core/inbox.js';
import { detectDialect, formatHookAnswer, isCursorPayload, normalizeHookInput } from '../core/hooks/dialect.js';
import { resolveMainRoot } from '../core/root-resolver.js';
import { inboxAgentKey } from '../modules/governance/index.js';

export interface HookInboxOptions {
  payload?: unknown;
  cli?: string;
  output?: (text: string) => void;
}

// The activity lane id of the calling session or sub-agent (same ids as the lane fold).
function laneKey(session: string, agent: string, agentType: string): string {
  if (!session) return '';
  if (agent) return `s:${session}/a:${agent}`;
  if (agentType) return `s:${session}/t:${agentType}`;
  return `s:${session}`;
}

// A message may sit under the lane id or under the key the MCP route uses; read both.
function agentKeys(lane: string): string[] {
  const mcpKey = inboxAgentKey();
  const runKey = mcpKey.startsWith('run:') ? mcpKey : '';
  const keys = [runKey || lane];
  if (!keys.includes(mcpKey) && mcpKey !== 'terminal') keys.push(mcpKey);
  return keys.filter(Boolean);
}

// A step is one finished tool call of the lane.
function stepCount(root: string, lane: string): number {
  if (!lane) return 0;
  return readEvents(root).events.filter((e) => e.kind === 'tool' && e.lane.id === lane).length;
}

function frame(message: InboxMessage): string {
  return `Message from the owner (sent ${message.at}): ${message.text}`;
}

const MAX_PAYLOAD_CHARS = 1_000_000;

/**
 * The hook payload on stdin, or undefined when there is none within a second, it is not JSON or it is
 * over the cap. Reading it here keeps the inbox hook off the heavy check module, since it runs every step.
 */
export function readInboxPayload(stream: NodeJS.ReadStream = process.stdin): Promise<unknown> {
  if (stream.isTTY) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    let data = '';
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      try {
        resolve(data.trim() ? JSON.parse(data) : undefined);
      } catch {
        resolve(undefined);
      }
    };
    setTimeout(done, 1000).unref();
    stream.setEncoding('utf8');
    stream.on('data', (chunk: string) => {
      data += chunk;
      if (data.length > MAX_PAYLOAD_CHARS) done();
    });
    stream.on('end', done);
    stream.on('error', done);
  });
}

/** `nativ hook inbox`: reads the payload, then delivers. The CLI command and the bin fast path share it. */
export async function runHookInboxCommand(targetDir: string | undefined, cli: string | undefined): Promise<void> {
  runHookInbox(targetDir, { payload: await readInboxPayload(), cli });
}

/** Prints pending owner messages in the CLI's context format and marks them delivered. */
export function runHookInbox(targetDir: string | undefined, options: HookInboxOptions): void {
  try {
    deliver(targetDir, options);
  } catch {
    // A hook must never fail the call it rides on.
  }
}

function deliver(targetDir: string | undefined, options: HookInboxOptions): void {
  const dialect = isCursorPayload(options.payload) ? 'cursor' : options.cli || detectDialect(options.payload);
  if (dialect === 'antigravity') return deliverAntigravity(targetDir, options);
  const input = normalizeHookInput(dialect, options.payload);
  if (!input || input.event === 'stop' || input.event === 'subagent-stop') return;
  const root = resolveMainRoot(targetDir ?? (input.cwd || process.cwd()));
  const lane = laneKey(input.session, input.agent, input.agentType);
  const found = agentKeys(lane).flatMap((key) =>
    pendingMessages(root, key).map((message) => ({ key, message })));
  if (!found.length) return;
  const text = found.map((f) => frame(f.message)).join('\n');
  const line = formatHookAnswer(dialect, { kind: 'context', text, event: input.event });
  if (!line) return;
  const step = stepCount(root, lane);
  for (const f of found) markDelivered(root, f.key, f.message.id, step, 'hook');
  (options.output ?? ((t: string) => process.stdout.write(t)))(`${line}\n`);
}

function write(options: HookInboxOptions): (text: string) => void {
  return options.output ?? ((t: string) => process.stdout.write(t));
}

// Antigravity: PreInvocation injects a userMessage; Stop asks the agent to continue.
function deliverAntigravity(targetDir: string | undefined, options: HookInboxOptions): void {
  const payload = options.payload as Record<string, unknown> | undefined;
  if (!payload || typeof payload !== 'object') return;
  const name = payload.hookEventName;
  if (name !== 'PreInvocation' && name !== 'Stop') return;
  const conversation = typeof payload.conversationId === 'string' ? payload.conversationId : '';
  if (!conversation) return;
  const cwd = typeof payload.cwd === 'string' ? payload.cwd : '';
  const root = resolveMainRoot(targetDir ?? (cwd || process.cwd()));
  const lane = laneKey(conversation, '', '');
  const keys = agentKeys(lane);
  const found = keys.flatMap((key) => pendingMessages(root, key).map((message) => ({ key, message })));
  if (!found.length) {
    if (name === 'PreInvocation') write(options)('{}\n');
    return;
  }
  const text = found.map((f) => frame(f.message)).join('\n');
  const answer = name === 'Stop'
    ? { decision: 'continue', reason: text }
    : { injectSteps: [{ userMessage: text }] };
  const step = stepCount(root, lane);
  write(options)(`${JSON.stringify(answer)}\n`);
  for (const f of found) markDelivered(root, f.key, f.message.id, step, 'hook');
}

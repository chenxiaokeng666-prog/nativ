import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { appendEvent, pruneEvents } from '../core/activity/event-log.js';
import type { ActivityEvent, TokenCounts } from '../core/activity/event-types.js';
import { captureToolEvent } from '../core/activity/transcript-capture.js';
import { fromDialectPayload } from '../core/activity/normalize.js';
import { detectDialect, isCursorPayload } from '../core/hooks/dialect.js';
import { readCoveredThrough } from '../core/scorecard/watermark.js';
import { resolveMainRoot } from '../core/root-resolver.js';
import { recordTaskClaim, resolveState, statePath } from '../modules/state/index.js';

export const STDIN_CAP = 1024 * 1024;
export const TRANSCRIPT_CAP = 50 * 1024 * 1024;
export const GIVE_UP_MS = 2000;

const MODEL_CAP = 64;

interface Summary {
  tokens: TokenCounts;
  models: string[];
}

// Resolves with the input, or null when it is over the cap.
function readStdin(): Promise<string | null> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    process.stdin.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > STDIN_CAP) resolve(null);
      else chunks.push(chunk);
    });
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', () => resolve(null));
  });
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function addLine(line: string, sum: Summary): void {
  let parsed: any;
  try {
    parsed = JSON.parse(line);
  } catch {
    return;
  }
  const message = parsed?.message;
  if (!message || typeof message !== 'object') return;
  const usage = message.usage;
  if (usage && typeof usage === 'object') {
    sum.tokens.input += num(usage.input_tokens);
    sum.tokens.output += num(usage.output_tokens);
    sum.tokens.cacheRead += num(usage.cache_read_input_tokens);
    sum.tokens.cacheCreation += num(usage.cache_creation_input_tokens);
  }
  const model = message.model;
  if (typeof model === 'string' && /^[\w.:-]+$/.test(model) && !sum.models.includes(model)) {
    sum.models.push(model.slice(0, MODEL_CAP));
  }
}

/** Sums usage and collects model ids from a transcript; reads at most 50 MB. */
export async function summarizeTranscript(file: string): Promise<Summary | null> {
  const sum: Summary = {
    tokens: { input: 0, output: 0, cacheRead: 0, cacheCreation: 0 },
    models: [],
  };
  try {
    const stream = fs.createReadStream(file, { end: TRANSCRIPT_CAP - 1 });
    const lines = readline.createInterface({ input: stream, crlfDelay: Infinity });
    for await (const line of lines) addLine(line, sum);
    return sum;
  } catch {
    return null;
  }
}

async function withTranscript(event: ActivityEvent, payload: any): Promise<void> {
  const file = payload?.agent_transcript_path;
  if (event.kind !== 'agent' || event.data.phase !== 'stop' || typeof file !== 'string') return;
  const sum = await summarizeTranscript(file);
  if (!sum) return;
  event.data.tokens = sum.tokens;
  if (sum.models.length) event.data.models = sum.models;
}

const DAY_MS = 24 * 60 * 60 * 1000;

// At most one prune a day; it honours the rollup watermark and reads nothing else.
function pruneDaily(main: string): void {
  const stamp = statePath(resolveState(main), 'eventsPruneStamp');
  try {
    if (Date.now() - fs.statSync(stamp).mtimeMs < DAY_MS) return;
  } catch {
    // No stamp yet: prune now.
  }
  fs.writeFileSync(stamp, '');
  pruneEvents(main, { coveredThrough: readCoveredThrough(main) });
}

function payloadCwd(payload: any): string {
  return typeof payload?.cwd === 'string' ? payload.cwd : '';
}

function hasState(main: string): boolean {
  const loc = resolveState(main);
  if (loc.mode === 'unmanaged') return false;
  return [loc.stateDir, loc.settingsDir].some((dir) => fs.existsSync(dir));
}

async function record(targetDir?: string, cli?: string): Promise<void> {
  if (process.env.NATIV_RUN_ID) return;
  const text = await readStdin();
  if (!text) return;
  let payload: any;
  try {
    payload = JSON.parse(text);
  } catch {
    return;
  }
  // Cursor also runs the Claude hooks in .claude/settings.json. Its payloads are recorded only by the
  // hooks nativ writes for Cursor itself, so a project with both never logs a call twice.
  const cursor = isCursorPayload(payload);
  const dialect = cursor ? 'cursor' : cli ? cli : detectDialect(payload);
  const event = fromDialectPayload(dialect, payload, process.env);
  if (!event) return;
  // Which CLI's hook fired, so doctor can show each tool's hooks really run.
  event.cli = dialect;
  await withTranscript(event, payload);
  const cwd = payloadCwd(payload) ? payloadCwd(payload) : process.cwd();
  const main = resolveMainRoot(targetDir ?? cwd);
  // Not a managed project: record nothing and create nothing.
  if (!hasState(main)) return;
  claimOnStart(main, event, dialect, payload);
  if (cursor && cli !== 'cursor') return;
  // An event too large to append still gets its transcript line.
  if (appendEvent(main, event)) pruneDaily(main);
  captureToolEvent(main, event);
  if (isProposalEvent(event, shellCommand(payload))) startAutoReview(main);
}

const PROPOSAL_VERBS = ['learn propose', 'plan propose', 'task escalate'];
const PROPOSAL_TOOL = /(?:^|_)(learn_propose|plan_propose|task_escalate)$/;

const SEGMENT_SPLIT = /&&|\|\||;|\|/;
const PROPOSAL_SEGMENT = new RegExp(
  '^(?:[A-Za-z_]\\w*=\\S*\\s+)*(?:nativ|node\\s+\\S*cli\\.js)\\s+' +
    '(learn propose|plan propose|task escalate)\\b',
);

function shellCommand(payload: any): string {
  const command = payload?.tool_input?.command;
  return typeof command === 'string' ? command : '';
}

function chainFilesProposal(command: string): boolean {
  return command.split(SEGMENT_SPLIT).some((part) => PROPOSAL_SEGMENT.test(part.trim()));
}

// A proposal another agent reviews: lesson, plan change or escalation, also when chained.
export function isProposalEvent(event: ActivityEvent, command = ''): boolean {
  if (event.kind !== 'tool' || !event.data.ok) return false;
  if (PROPOSAL_VERBS.includes(event.data.nativ ?? '')) return true;
  if (PROPOSAL_TOOL.test(event.data.name)) return true;
  return chainFilesProposal(command);
}

/**
 * Starts `nativ review --auto` detached, so the agent never waits on the review: without Studio open, nothing
 * else would review the proposal. The run itself honours review.auto and the queue. Never throws.
 */
export function startAutoReview(main: string, spawnFn: typeof spawn = spawn): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    const child = spawnFn(process.execPath, [entry, 'review', '--auto', '--dir', main], {
      cwd: main, detached: true, stdio: 'ignore', windowsHide: true,
    });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/**
 * A `nativ task start` that succeeded claims the task for the session that ran it. Success is read
 * from the tool's output, because a refused start (another agent holds it) also ends in a post-tool
 * event; with no output to read, nothing is claimed and the write guard keeps its older rule.
 */
export function claimOnStart(main: string, event: ActivityEvent, cli: string, payload: any): boolean {
  if (event.kind !== 'tool' || !event.data.ok || !event.task || !event.lane.session) return false;
  const started = event.data.nativ === 'task start' || /(?:^|_)task_start$/.test(event.data.name);
  if (!started) return false;
  // Colour codes may sit around the bold task id; JSON escapes them as \u001b.
  const response = JSON.stringify(payload?.tool_response ?? payload?.tool_output ?? payload?.output ?? payload?.toolResult ?? '').replace(/\\u001b\[[0-9;]*m/g, '');
  if (!response.includes(`Task [${event.task.id}] marked as`)) return false;
  return recordTaskClaim(main, event.task.id, {
    session: event.lane.session, cli, ...(event.lane.agent ? { agent: event.lane.agent } : {}), at: event.at,
  });
}

/** Hook entry: records one activity event; prints nothing and never fails. */
export async function runHookEvent(targetDir?: string, cli?: string): Promise<void> {
  const timer = setTimeout(() => process.exit(0), GIVE_UP_MS);
  try {
    await record(targetDir, cli);
  } catch {
    // A hook must never fail the call it observes.
  }
  clearTimeout(timer);
  process.stdin.destroy();
}

// Reads the CLI name and the target dir from `hook event` args; the value is read only when the flag is present.
export function parseHookEventArgs(rest: string[]): { dir?: string; cli?: string } {
  const at = rest.indexOf('--cli');
  const inline = rest.find((arg) => arg.startsWith('--cli='));
  const cli = inline ? inline.slice(6) || undefined : at === -1 ? undefined : rest[at + 1];
  const valueAt = at === -1 ? -1 : at + 1;
  const positional = rest.filter((arg, i) => !arg.startsWith('-') && i !== valueAt);
  return { dir: positional[0], cli };
}

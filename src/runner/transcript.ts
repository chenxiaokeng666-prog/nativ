import fs from 'node:fs';
import path from 'node:path';
import { settingsWrite } from '../modules/settings/index.js';
import { resolveState, statePath } from '../modules/state/index.js';
import { MASK } from '../db/env-parser.js';
import { redactSecrets } from '../core/redact.js';

export const TRANSCRIPT_VERSION = 2;
export const MAX_DIFF_LINES = 400;
export const MAX_CHECK_RAW_BYTES = 64 * 1024;
export const DEFAULT_MAX_TRANSCRIPTS = 200;
const DEFAULT_MAX_BYTES = 5 * 1024 * 1024;
const DEFAULT_MAX_FIELD_CHARS = 20_000;
const MAX_DEPTH = 8;
const MAX_ITEMS = 200;
const SECRET_KEY = /pass(word|wd)|pwd|secret|token|api[_-]?key|access[_-]?key|authorization/i;
const RESERVED = ['v', 'seq', 'at', 'step', 'type', 'kind'];

export type TranscriptType =
  | 'run_start' | 'prompt' | 'session' | 'assistant_text' | 'thinking' | 'tool_call'
  | 'tool_result' | 'usage' | 'note' | 'truncated' | 'run_end' | 'edit';

/** The seven version 2 kinds. */
export type TranscriptKind = 'brief' | 'say' | 'tool' | 'edit' | 'owner' | 'check' | 'status';
export type TranscriptWriteType = TranscriptType | TranscriptKind;
const KINDS: string[] = ['brief', 'say', 'tool', 'edit', 'owner', 'check', 'status'];

export type TranscriptFields = Record<string, unknown>;
/** An event before the writer stamps it with a version, an order number and a time. */
export type TranscriptPart = [TranscriptType, TranscriptFields];
export type V2Part = [TranscriptKind, TranscriptFields];
export type TranscriptEvent = TranscriptFields & { v: number; seq: number; at: string; step: number; kind: string };

/** A root that does not exist has no transcripts; it must not resolve to a parent's folder. */
export const transcriptDir = (root: string): string =>
  fs.existsSync(root)
    ? statePath(resolveState(root), 'transcriptsDir')
    : path.join(root, 'nativ-missing-root', 'transcripts');
export const transcriptFile = (root: string, runId: string): string =>
  path.join(transcriptDir(root), `${runId}.jsonl`);

/** On unless .nativ/config.json says `"transcripts": false`; an unreadable file keeps it on. */
export function transcriptsEnabled(root: string): boolean {
  return settingsWrite.readProjectConfig(root)?.transcripts !== false;
}

/** Keeps the start and the end of long text: errors and results usually sit at the end. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = Math.floor(max * 0.4);
  return `${text.slice(0, head)}\n[... ${text.length - max} characters omitted ...]\n${text.slice(-(max - head))}`;
}

const describeTarget = (input: unknown): string => {
  if (!input || typeof input !== 'object') return '';
  const i = input as Record<string, unknown>;
  const pick = i.command ?? i.file_path ?? i.path ?? i.pattern ?? i.url ?? i.description;
  return typeof pick === 'string' ? pick.split('\n')[0].slice(0, 160) : '';
};

/** Maps a version 1 event type (or a version 2 kind) onto a version 2 kind. */
export function toV2(type: string, f: TranscriptFields): V2Part {
  if (KINDS.includes(type)) return [type as TranscriptKind, f];
  switch (type) {
    case 'run_start': return ['status', { ...f, state: 'running' }];
    case 'run_end': return ['status', { ...f, state: f.status === 'completed' ? 'done' : 'failed' }];
    case 'prompt': return ['brief', f];
    case 'assistant_text': return ['say', f];
    case 'thinking': return ['say', { ...f, thinking: true }];
    case 'session': return ['say', { ...f, text: `Session started${f.model ? ` with ${String(f.model)}` : ''}` }];
    case 'tool_call': return ['tool', { ...f, tool: f.name, target: describeTarget(f.input) }];
    case 'tool_result': return ['tool', { ...f, result: f.output, ok: !f.isError }];
    case 'usage': return ['status', { ...f, state: 'running' }];
    case 'truncated': return ['say', { text: String(f.reason ?? 'Recording stopped.'), truncated: true }];
    default: return ['say', { ...f, text: typeof f.text === 'string' ? f.text : '' }];
  }
}

const isEnd = (kind: string, f: TranscriptFields): boolean =>
  kind === 'status' && (f.state === 'done' || f.state === 'failed');

/** Unified diff capped at 400 lines. */
export function capDiff(diff: string): string {
  const lines = diff.split('\n');
  if (lines.length <= MAX_DIFF_LINES) return diff;
  const hidden = lines.length - MAX_DIFF_LINES;
  return `${lines.slice(0, MAX_DIFF_LINES).join('\n')}\n[... ${hidden} more lines ...]`;
}

/** Raw check output capped at 64 KB, keeping the end where failures show. */
export function capRaw(raw: string): string {
  if (Buffer.byteLength(raw, 'utf8') <= MAX_CHECK_RAW_BYTES) return raw;
  return clip(raw, MAX_CHECK_RAW_BYTES - 200);
}

interface ScrubContext {
  secrets: string[];
  maxChars: number;
}

function scrub(value: unknown, depth: number, ctx: ScrubContext): unknown {
  if (typeof value === 'string') return clip(redactSecrets(value, ctx.secrets), ctx.maxChars);
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return String(value);
  if (typeof value !== 'object') return undefined;
  if (depth >= MAX_DEPTH) return '[...]';
  if (Array.isArray(value)) return value.slice(0, MAX_ITEMS).map((v) => scrub(v, depth + 1, ctx));
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value as object).slice(0, MAX_ITEMS)) {
    if (v === undefined) continue;
    // A field named like a credential is masked whole, since its value has no pattern to match.
    out[key] = typeof v === 'string' && SECRET_KEY.test(key) ? MASK : scrub(v, depth + 1, ctx);
  }
  return out;
}

export interface TranscriptOptions {
  /** Exact values (API keys) to mask wherever they appear. */
  secrets?: string[];
  maxBytes?: number;
  maxFieldChars?: number;
}

/**
 * Appends one JSON line per event. Recording is advisory: nothing here may throw into a run,
 * so a read-only folder or a full disk just stops the recording.
 */
export class TranscriptWriter {
  private seq = 0;
  private step = 0;
  private bytes = 0;
  private full = false;
  private closed = false;
  private broken = false;

  constructor(readonly file: string, private readonly options: TranscriptOptions = {}) {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, '', 'utf8');
    } catch {
      this.broken = true;
    }
  }

  write(type: TranscriptWriteType, fields: TranscriptFields = {}): void {
    if (this.broken || this.closed) return;
    // The closing event always lands, so a capped transcript still says how the run ended.
    const [kind, body] = toV2(type, fields);
    const ending = isEnd(kind, body);
    if (this.full && !ending) return;
    const line = this.render(kind, body);
    if (line === null) return;
    const max = this.options.maxBytes ?? DEFAULT_MAX_BYTES;
    if (!ending && this.bytes + Buffer.byteLength(line, 'utf8') > max) {
      this.full = true;
      const marker = this.render('say', { text: `The transcript reached ${max} bytes.`, truncated: true });
      if (marker) this.append(marker);
      return;
    }
    this.append(line);
    if (ending) this.closed = true;
  }

  writeParts(parts: TranscriptPart[]): void {
    for (const [type, fields] of parts) this.write(type, fields);
  }

  private render(kind: TranscriptKind, fields: TranscriptFields): string | null {
    try {
      const secrets = this.options.secrets ?? [];
      const ctx = { secrets, maxChars: this.options.maxFieldChars ?? DEFAULT_MAX_FIELD_CHARS };
      const body = scrub(fields, 0, ctx) as TranscriptFields;
      for (const key of RESERVED) delete body[key];
      // Redaction runs before the size caps, so a cut never splits a secret into a leak.
      if (typeof fields.diff === 'string') body.diff = capDiff(redactSecrets(fields.diff, secrets));
      if (typeof fields.raw === 'string') body.raw = capRaw(redactSecrets(fields.raw, secrets));
      if (kind === 'say' || (kind === 'tool' && body.result === undefined)) this.step++;
      const head = { v: TRANSCRIPT_VERSION, seq: ++this.seq, at: new Date().toISOString(), step: this.step, kind };
      return `${JSON.stringify({ ...head, ...body })}\n`;
    } catch {
      return null;
    }
  }

  private append(line: string): void {
    try {
      fs.appendFileSync(this.file, line, 'utf8');
      this.bytes += Buffer.byteLength(line, 'utf8');
    } catch {
      this.broken = true;
    }
  }
}

/** Deletes the oldest transcripts beyond `keep`, so recording never grows without bound. */
export function pruneTranscripts(dir: string, keep: number = DEFAULT_MAX_TRANSCRIPTS): number {
  try {
    const files = fs.readdirSync(dir)
      .filter((f) => f.endsWith('.jsonl'))
      .map((f) => ({ f, at: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.at - a.at);
    let removed = 0;
    for (const { f } of files.slice(Math.max(0, keep))) {
      try {
        fs.rmSync(path.join(dir, f));
        removed++;
      } catch {
        // A file in use stays; the next run prunes again.
      }
    }
    return removed;
  } catch {
    return 0;
  }
}

// ─── Mapping the two engines onto one event format ─────────────────────────────

const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map((c: any) => (typeof c?.text === 'string' ? c.text : '')).filter(Boolean).join('\n');
}

/** Assistant content blocks. The Messages API and Claude Code's stream use the same shape. */
export function blockParts(blocks: unknown): TranscriptPart[] {
  const parts: TranscriptPart[] = [];
  for (const block of Array.isArray(blocks) ? blocks : []) {
    if (block?.type === 'text' && String(block.text ?? '').trim()) parts.push(['assistant_text', { text: block.text }]);
    else if (block?.type === 'thinking' && String(block.thinking ?? '').trim()) parts.push(['thinking', { text: block.thinking }]);
    else if (block?.type === 'tool_use') parts.push(['tool_call', { id: block.id, name: block.name, input: block.input }]);
  }
  return parts;
}

function resultParts(content: unknown): TranscriptPart[] {
  const parts: TranscriptPart[] = [];
  for (const block of Array.isArray(content) ? content : []) {
    if (block?.type !== 'tool_result') continue;
    parts.push(['tool_result', { id: block.tool_use_id, isError: Boolean(block.is_error), output: textOf(block.content) }]);
  }
  return parts;
}

/** One line of `claude -p --output-format stream-json` as events. Anything unrecognised is dropped. */
export function streamLineParts(line: string): TranscriptPart[] {
  const trimmed = line.trim();
  if (!trimmed) return [];
  let event: any;
  try {
    event = JSON.parse(trimmed);
  } catch {
    return [['note', { text: trimmed }]];
  }
  if (!event || typeof event !== 'object' || Array.isArray(event)) return [['note', { text: trimmed }]];

  switch (event.type) {
    case 'system':
      if (event.subtype !== 'init') return [];
      return [['session', {
        model: event.model,
        tools: Array.isArray(event.tools) ? event.tools.length : undefined,
        sessionId: event.session_id,
      }]];
    case 'assistant':
      return blockParts(event.message?.content);
    case 'user':
      return resultParts(event.message?.content);
    case 'result': {
      const u = event.usage ?? {};
      return [['usage', {
        scope: 'run',
        subtype: event.subtype,
        isError: Boolean(event.is_error),
        turns: count(event.num_turns),
        durationMs: count(event.duration_ms),
        costUsd: typeof event.total_cost_usd === 'number' ? event.total_cost_usd : undefined,
        inputTokens: count(u.input_tokens),
        outputTokens: count(u.output_tokens),
        cacheCreationTokens: count(u.cache_creation_input_tokens),
        cacheReadTokens: count(u.cache_read_input_tokens),
      }]];
    }
    default:
      return [];
  }
}

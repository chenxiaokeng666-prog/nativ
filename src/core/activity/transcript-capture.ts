import fs from 'node:fs';
import path from 'node:path';
import {
  TranscriptWriter,
  transcriptDir,
  transcriptsEnabled,
  type TranscriptEvent,
} from '../../runner/transcript.js';
import type { ActivityEvent } from './event-types.js';

const TAIL_BYTES = 8192;
const MAX_FILE_BYTES = 5 * 1024 * 1024;

const laneFileName = (laneId: string): string => `${laneId.replace(/[^\w.-]/g, '_').slice(0, 100)}.jsonl`;

function lastEvent(file: string): TranscriptEvent | null {
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const length = Math.min(size, TAIL_BYTES);
    const buf = Buffer.alloc(length);
    fs.readSync(fd, buf, 0, length, size - length);
    const lines = buf.toString('utf8').split('\n').filter(Boolean);
    return JSON.parse(lines[lines.length - 1]) as TranscriptEvent;
  } catch {
    return null;
  }
  finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

// The writer truncates its file, so it renders into a scratch file and the line is appended here.
function renderLine(dir: string, fields: Record<string, unknown>): TranscriptEvent | null {
  const scratch = path.join(dir, `.capture-${process.pid}-${Date.now()}.tmp`);
  try {
    new TranscriptWriter(scratch).write('tool', fields);
    return JSON.parse(fs.readFileSync(scratch, 'utf8').trim()) as TranscriptEvent;
  } catch {
    return null;
  } finally {
    fs.rmSync(scratch, { force: true });
  }
}

function toolFields(event: ActivityEvent): Record<string, unknown> | null {
  if (event.kind !== 'tool') return null;
  const { name, path: file, program, added, removed, ok } = event.data;
  const target = file ?? program ?? '';
  return { tool: name, target, ok, added, removed };
}

/** Appends one version 2 tool event to the lane's transcript. Never throws. */
export function captureToolEvent(root: string, event: ActivityEvent): void {
  try {
    const fields = toolFields(event);
    if (!fields || !transcriptsEnabled(root)) return;
    const dir = transcriptDir(root);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, laneFileName(event.lane.id));
    const prior = fs.existsSync(file) ? lastEvent(file) : null;
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_FILE_BYTES) return;
    const line = renderLine(dir, fields);
    if (!line) return;
    line.seq = (prior?.seq ?? 0) + 1;
    line.step = (prior?.step ?? 0) + 1;
    fs.appendFileSync(file, `${JSON.stringify(line)}\n`, 'utf8');
  } catch {
    // Capture is advisory; the hook answer never depends on it.
  }
}

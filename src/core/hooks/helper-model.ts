import { resolveRole } from '../model-routing.js';
import fs from 'node:fs';
import path from 'node:path';
import { ROLE_ENV, worktreeTaskId } from '../enforcement.js';
import { resolveProjectRoot } from '../root-resolver.js';
import { recordRoleViolation } from '../telemetry.js';
import { appendEvent } from '../activity/event-log.js';
import { agentTypeFields, cleanPath, cleanText, spawnFacts } from '../activity/normalize.js';
import type { EventLane } from '../activity/event-types.js';
import { resolveState } from '../../modules/state/index.js';

export interface HelperSpawn {
  root: string;
  agentType: string;
  toolInput: Record<string, unknown>;
}

function bare(agentType: string): string {
  return agentType.trim().toLowerCase().replace(/^nativ:/, '');
}

function ask(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** The deny text when a worker's helper asks for another model, else null. */
export function helperModelMessage(spawn: HelperSpawn): string | null {
  if (bare(spawn.agentType) !== 'worker') return null;
  const wanted = ask(spawn.toolInput.model);
  if (!wanted) return null;
  const own = resolveRole(spawn.root, 'worker');
  const provider = ask(spawn.toolInput.provider);
  const wrongProvider = provider !== '' && provider !== own.provider;
  if (!own.model || (wanted === own.model && !wrongProvider)) return null;
  return `Helpers use the worker's model (${own.model}). Remove the model or set it to ${own.model}.`;
}

const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

// Same lane rules as the activity normaliser, kept here so the hook path imports nothing heavier.
export function violationLane(payload: unknown): EventLane {
  const p = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const session = cleanText(p.session_id);
  const agent = cleanText(p.agent_id);
  const agentType = cleanText(p.agent_type);
  if (!session) return { id: 'cli:terminal' };
  if (!agent && !agentType) {
    return { id: `s:${session}`, session, role: cleanText(process.env[ROLE_ENV]) ?? 'main' };
  }
  const id = agent ? `s:${session}/a:${agent}` : `s:${session}/t:${agentType}`;
  const lane: EventLane = { id, session };
  if (agent) lane.agent = agent;
  if (agentType) {
    lane.agentType = agentType;
    Object.assign(lane, agentTypeFields(session, agentType));
  }
  return lane;
}

function runLane(runId: string): EventLane {
  const lane: EventLane = { id: `run:${runId}`, runId };
  const role = cleanText(process.env[ROLE_ENV]);
  if (role) lane.role = role;
  return lane;
}

// A runner run gets its run lane and env task; a chat call gets its payload lane.
function violationOwner(root: string, payload: unknown) {
  const runId = cleanText(process.env.NATIV_RUN_ID);
  const p = (payload && typeof payload === 'object' ? payload : {}) as Record<string, unknown>;
  const cwd = text(p.cwd) ?? root;
  const wtTask = cleanText(worktreeTaskId(root, cwd));
  const envTask = runId ? cleanText(process.env.NATIV_TASK_ID) : undefined;
  const id = wtTask ?? envTask;
  const via = wtTask ? ('worktree' as const) : ('env' as const);
  return { lane: runId ? runLane(runId) : violationLane(payload), task: id ? { id, via } : undefined };
}

export function emitViolationEvent(
  root: string,
  payload: unknown,
  data: { rule: string; mode: string; tool: string; path: string },
): void {
  try {
    const tool = cleanText(data.tool) ?? 'unknown';
    const safePath = cleanPath(data.path);
    const useId = cleanText((payload as { tool_use_id?: unknown }).tool_use_id);
    const { lane, task } = violationOwner(root, payload);
    appendEvent(root, {
      v: 1,
      at: new Date().toISOString(),
      src: process.env.NATIV_RUN_ID ? 'runner' : 'hook',
      lane,
      ...(task ? { task } : {}),
      kind: 'violation',
      data: { rule: data.rule, mode: data.mode, tool, path: safePath ?? '', ...(useId ? { useId } : {}) },
    });
  } catch {
    // Activity logging must never change the hook decision.
  }
}

// A chat spawn is recorded here, at PreToolUse, and not at PostToolUse.
export function emitSpawnEvent(payload: unknown, fallbackCwd: string): void {
  if (process.env.NATIV_RUN_ID) return;
  try {
    const facts = spawnFacts(payload);
    if (!facts) return;
    const cwd = text((payload as { cwd?: unknown }).cwd) ?? fallbackCwd;
    const root = resolveProjectRoot(cwd);
    if (!fs.existsSync(resolveState(root).stateDir)) return;
    appendEvent(root, {
      v: 1,
      at: new Date().toISOString(),
      src: 'hook',
      lane: violationLane(payload),
      ...(facts.task ? { task: facts.task } : {}),
      kind: 'tool',
      data: facts.data,
    });
  } catch {
    // Activity logging must never change the hook decision.
  }
}

/** Payloads are a few hundred bytes; anything past this is not a hook call. */
const MAX_STDIN_BYTES = 1_000_000;

export function readStdin(stream: NodeJS.ReadableStream): Promise<string> {
  return new Promise((resolve) => {
    let data = '';
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve(data);
    };
    stream.setEncoding('utf8');
    stream.on('data', (chunk: string) => {
      data += chunk;
      if (data.length > MAX_STDIN_BYTES) done();
    });
    stream.on('end', done);
    stream.on('error', done);
  });
}

/** A helper-model violation goes to telemetry and the activity log, in warn and block mode. */
export async function recordHelperViolation(root: string, payload: unknown, mode: string): Promise<void> {
  if (!fs.existsSync(resolveState(root).stateDir)) return;
  const logged = mode === 'block' ? 'block' : 'warn';
  await recordRoleViolation(root, { rule: 'helper_model', mode: logged, tool: 'Agent', path: '', taskIds: [] });
  emitViolationEvent(root, payload, { rule: 'helper_model', mode: logged, tool: 'Agent', path: '' });
}

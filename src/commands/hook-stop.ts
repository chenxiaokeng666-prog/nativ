// `nativ hook stop`: Claude Code's Stop and SubagentStop hook. It sends an agent back once when it is about to
// stop with nativ work still open, and prints nothing otherwise. It never keeps an agent from stopping by failing.
import fs from 'node:fs';
import { readStopNudges, recordStopNudge, stopVerdict } from '../modules/guards/index.js';
import { planStore } from '../modules/plan/index.js';
import { readTaskClaims, resolveMainRoot, resolveState, statePath } from '../modules/state/index.js';
import { readHookStdin } from './hook-payload.js';

export interface HookStopOptions {
  payload?: unknown;
  env?: NodeJS.ProcessEnv;
  now?: number;
  output?: (text: string) => void;
}

const EVENTS: Record<string, 'stop' | 'subagent-stop'> = { Stop: 'stop', SubagentStop: 'subagent-stop' };
const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** The JSON line that sends the agent back, or null to let it stop. Claude Code payloads only. */
export function stopAnswer(targetDir: string | undefined, options: HookStopOptions): string | null {
  const payload = options.payload && typeof options.payload === 'object' ? options.payload as Record<string, unknown> : null;
  const event = payload ? EVENTS[text(payload.hook_event_name)] : undefined;
  if (!payload || !event) return null;
  const env = options.env ?? process.env;
  // A session the queue or Studio started is supervised by its runner, which settles its task itself.
  if (env.NATIV_RUN_ID) return null;
  const root = resolveMainRoot(targetDir ?? (text(payload.cwd) || process.cwd()));
  const loc = resolveState(root);
  if (!fs.existsSync(statePath(loc, 'plan'))) return null;
  const role = text(env.NATIV_ROLE).trim().toLowerCase();
  const now = options.now ?? Date.now();
  const verdict = stopVerdict(
    {
      event, session: text(payload.session_id), agent: text(payload.agent_id),
      active: payload.stop_hook_active === true, pm: !role || role === 'pm',
    },
    {
      plan: planStore.readPlan(root), claims: readTaskClaims(root), nudged: readStopNudges(root),
      queueHeld: fs.existsSync(statePath(loc, 'queueLock')), now,
    },
  );
  if (!verdict.block) return null;
  if (verdict.nudge) recordStopNudge(root, verdict.nudge, new Date(now).toISOString());
  return JSON.stringify({ decision: 'block', reason: verdict.reason });
}

/** Reads the payload and prints the answer. Only Claude Code reads it; anything that goes wrong lets the agent stop. */
export async function runHookStop(
  targetDir: string | undefined,
  cli: string | undefined,
  options: HookStopOptions = {},
): Promise<void> {
  try {
    if (cli && cli !== 'claude') return;
    const payload = options.payload ?? await readHookStdin();
    const line = stopAnswer(targetDir, { ...options, payload });
    if (line) (options.output ?? ((t: string) => process.stdout.write(t)))(`${line}\n`);
  } catch {
    // A stop hook must never trap an agent.
  }
}

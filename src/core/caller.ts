import type { HookDialect } from './hooks/dialect.js';

export type Caller = 'subagent' | 'worker-run' | 'pm' | 'unknown';

// The one list of verbs only the project manager may run.
export const PM_ONLY_VERBS = [
  'decide', 'task answer', 'escalation settle', 'card open',
  'skills map', 'parts on', 'parts off', 'release prepare', 'finding answer',
  'dev link', 'dev unlink',
] as const;

// Dialects whose tool calls identify the main session; others must say NATIV_ROLE=pm.
const AGENT_IDENTITY: HookDialect[] = ['claude'];

// Identity comes only from the hook payload and process env, never flags or argv.
export function callerOf(
  payload: Record<string, unknown>,
  env: Record<string, string | undefined>,
  dialect: HookDialect,
): Caller {
  const role = (env.NATIV_ROLE ?? '').trim();
  const hasIdentity = AGENT_IDENTITY.includes(dialect);
  const agentType = typeof payload.agent_type === 'string' ? payload.agent_type.trim() : '';
  if (agentType) return 'subagent';
  if (role && role !== 'pm') return 'worker-run';
  if (role === 'pm') return 'pm';
  // A spawned headless run has run markers but may lack a role.
  if (env.NATIV_RUN_ID?.trim() || env.NATIV_TASK_ID?.trim()) return 'worker-run';
  return hasIdentity ? 'pm' : 'unknown';
}

import fs from 'node:fs';
import path from 'node:path';
import { parseJsonLoose, worktreeTaskId } from '../enforcement.js';
import { resolveState, statePath } from '../../modules/state/index.js';

type ConversationMap = Record<string, string>;

function mapFile(root: string): string {
  return path.join(resolveState(root).settingsDir, 'conversations.json');
}

function readMap(root: string): ConversationMap {
  try {
    return parseJsonLoose<ConversationMap>(fs.readFileSync(mapFile(root), 'utf8'));
  } catch {
    return {};
  }
}

/** The in-progress task claimed by this agent id, or null. */
function heldTaskId(root: string, agentId: string): string | null {
  if (!agentId) return null;
  try {
    const plan = parseJsonLoose<{ milestones?: Array<{ tasks?: Array<Record<string, unknown>> }> }>(
      fs.readFileSync(statePath(resolveState(root), 'plan'), 'utf8'),
    );
    const tasks = (plan.milestones ?? []).flatMap((m) => m.tasks ?? []);
    const held = tasks.find((t) => t.status === 'in_progress' && t.claimedBy === agentId);
    return typeof held?.id === 'string' ? held.id : null;
  } catch {
    return null;
  }
}

/** Remembers which task a conversation works on; a payload alone carries no agent identity. */
export function recordConversation(
  root: string,
  conversationId: string,
  cwd: string,
  agentId = '',
): string | null {
  if (!conversationId) return null;
  const taskId = worktreeTaskId(root, cwd) ?? heldTaskId(root, agentId);
  if (!taskId) return null;
  const map = readMap(root);
  map[conversationId] = taskId;
  fs.mkdirSync(path.dirname(mapFile(root)), { recursive: true });
  fs.writeFileSync(mapFile(root), JSON.stringify(map, null, 2), 'utf8');
  return taskId;
}

/** The task a conversation was recorded for, else the worktree task of its cwd, else null. */
export function resolveConversationTask(root: string, conversationId: string, cwd: string): string | null {
  const recorded = conversationId ? readMap(root)[conversationId] : undefined;
  return recorded ?? worktreeTaskId(root, cwd);
}

// Answers for the Worktrees tab: the canvas's three copies, with the counts it draws.
import tasks from './tasks.mjs';

const tree = (id, state, extra) => ({ path: `/work/${id}`, head: 'abc1234', branch: `agent/${id}`,
  isAgentWorktree: true, taskId: id, taskStatus: state === 'ready' ? 'completed' : 'in_progress',
  mergeEligible: state === 'ready', mergeBlockedReason: null, agent: 'worker', provider: 'claude',
  model: 'sonnet-5-5', gitError: null, state, ...extra });

export default {
  ...tasks,
  '/api/pipeline/worktrees': { ok: true, baseBranch: 'dev', worktrees: [
    tree('task-241', 'working', { filesChanged: 2, aheadOfDev: 3 }),
    tree('task-240', 'checking', { filesChanged: 4, aheadOfDev: 2, provider: 'openai', model: 'gpt-5' }),
    tree('task-239', 'ready', { filesChanged: 3, aheadOfDev: 0 })
  ] }
};

// Shared fixture answers for the canvas check. The values are the canvas sample data
// (.ai/design/bento); where the canvas shows a placeholder such as "[$ total]" the number is invented.
// A screen file in screens/<screen>.mjs may export default { '<path>': body | (url) => body }
// to add or replace answers for that screen only. Shapes follow the route code in src/server/routes.
// The clock is a Sunday, so a seven day spend list ending today has Thursday in the middle.
export const NOW = Date.parse('2026-10-04T15:45:00.000Z');
const MIN = 60_000;
const at = (hhmm, dayBack = 0) => {
  const d = new Date(NOW - dayBack * 86_400_000);
  return `${d.toISOString().slice(0, 10)}T${hhmm}:00.000Z`;
};
const ago = (mins) => new Date(NOW - mins * MIN).toISOString();
const day = (back) => new Date(NOW - back * 86_400_000).toISOString().slice(0, 10);

function task(id, title, status, role, deps = [], extra = {}) {
  return {
    id, title, status, assignedSubagent: role, dependencies: deps, targetFiles: [`src/${id}.ts`],
    verificationCommand: 'npm test', notes: '', complexity: 'standard', acceptanceCriteria: [],
    isAvailable: status === 'pending' && deps.length === 0, circuitBreaker: { consecutiveFailures: 0 },
    ...extra
  };
}

const m30 = [
  task('task-237', 'Event log for the activity lanes', 'completed', 'worker'),
  task('task-238', 'Usage share of the limit window', 'completed', 'worker'),
  task('task-239', 'Owner pause and keyed runner controls', 'completed', 'worker'),
  task('task-240', 'Shared panel renderers for lanes, digest and needs-you rows', 'in_progress', 'worker'),
  task('task-241', 'Mission Control page', 'in_progress', 'worker'),
  task('task-242', 'Document Mission Control', 'pending', 'documenter', ['task-241']),
  task('task-243', 'Register suites and run the full regression', 'pending', 'worker', ['task-242']),
  task('task-304', 'Attribution test covers a subagent violation', 'pending', 'worker'),
  task('task-305', 'Update the contract tests', 'pending', 'worker', ['task-243'])
];
const milestones = [
  { id: 'm29', name: 'Lane attribution', status: 'completed',
    tasks: [task('task-236', 'Attribute lanes to roles', 'completed', 'worker')] },
  { id: 'm30', name: 'Autonomous office', status: 'in_progress', tasks: m30 }
];

const crumb = (id, role, start, end, extra = {}) => ({
  taskId: id, title: m30.find((t) => t.id === id)?.title ?? id, assignedSubagent: role,
  status: end ? 'completed' : 'in_progress', startedAt: start, completedAt: end,
  durationMs: end ? Date.parse(end) - Date.parse(start) : 0, verification: null, estimated: null,
  actual: null, varianceUsd: null, runs: [], ...extra
});
const taskBreakdowns = [
  crumb('task-237', 'worker', at('13:40'), at('14:20'), { actual: usageView(0.9) }),
  crumb('task-238', 'worker', at('14:30'), at('14:55'), { actual: usageView(0.6) }),
  crumb('task-239', 'worker', at('15:20'), at('15:41'), { actual: usageView(0.8) }),
  crumb('task-240', 'worker', at('15:36'), null),
  crumb('task-241', 'worker', at('15:09'), null)
];
function usageView(cost) {
  return { model: 'claude-sonnet-5-5', turns: 6, inputTokens: 9000, outputTokens: 2500,
    cacheCreationTokens: 0, cacheReadTokens: 12000, thinkingTokens: 0, costUsd: cost };
}

const runner = (runId, taskId, status, model, start) => ({
  runId, taskId, status, engine: 'cli', model, thinking: null, usage: null, pid: null,
  branch: `agent/${taskId}`, worktreeDir: `/work/${taskId}`, command: 'agent', startedAt: start,
  endedAt: null, durationMs: null, exitCode: null, signal: null, timeoutSeconds: 1800
});
const runs = [runner('run-241', 'task-241', 'running', 'claude-sonnet-5-5', at('15:09')),
  runner('run-240', 'task-240', 'verifying', 'gpt-5', at('15:36'))];

const stats = (tasks, rate, cost, n) => ({ tasks, firstTryRate: rate, costUsd: cost, runs: n });
const agent = (key, role, taskId, provider, model, effort, state, step, doing, st) => ({
  key, role, taskId, runId: taskId ? `run-${taskId.slice(-3)}` : null, provider, model, effort, state,
  step, doing, stats: st
});
const agents = [
  agent('worker-241', 'worker', 'task-241', 'claude-cli', 'claude-sonnet-5-5', 'medium', 'working', 7,
    'Writing the Mission Control page', stats(44, 0.67, 18.4, 44)),
  agent('worker-240', 'worker', 'task-240', 'codex-cli', 'gpt-5', 'high', 'checking', 3,
    'Running its check (attempt 1 of 3)', stats(5, 0.8, 6.2, 5)),
  agent('verifier', 'verifier', null, 'gemini-cli', 'gemini-2.5-pro', 'low', 'working', 2,
    'Re-checking the lane attribution test', stats(11, null, 3.1, 11)),
  agent('architect', 'architect', null, 'claude-cli', 'claude-opus-5-5', 'high', 'waiting', 1,
    'Waiting for your design pick', stats(9, null, 9.8, 9)),
  agent('explorer', 'explorer', null, 'claude-cli', 'claude-haiku-5-5', 'low', 'idle', null,
    'Last mapped the code at 5b253ae.', stats(6, null, 0.4, 6)),
  agent('documenter', 'documenter', null, 'claude-cli', 'claude-haiku-5-5', 'low', 'idle', null,
    'Updates docs after a milestone passes.', stats(4, null, 0.3, 4))
];

const pipeline = {
  version: '1.0.0',
  contracts: { masterPlanExists: true, contextExists: true, dbSchemaExists: true,
    apiContractsExists: true, uiSpecsExists: true },
  styleDecisions: [],
  milestones: { total: 2, completed: 1, inProgress: 1, pending: 0 },
  tasks: { total: 10, completed: 4, inProgress: 2, pending: 4, blocked: 0, dropped: 0,
    progressPercentage: 40 },
  telemetry: { totalTokens: 90000, estimatedCostUsd: 5.1, actualSpendUsd: 5.1, cacheReadTokens: 60000,
    cacheCreationTokens: 0, thinkingTokens: 0, cacheHitRate: 0.7 },
  activeMilestoneId: 'm30', overallStatus: 'in_progress'
};

const measure = (id, value, target, last, verdict, checked) => ({
  id, value, target, last, verdict, checked, needed: 5
});
const measures = [
  measure('firstTryRate', 0.88, 0.8, 0.81, 'On track', 17),
  measure('fixAttempts', 1.2, 1.5, 1.4, 'On track', 17),
  measure('minutesToVerified', 14, 12, 11, 'Worth a look', 17),
  measure('scopeViolations', 1, 0, 3, 'Worth a look', 17)
];
const byModel = [{ label: 'claude · haiku-5-5', passed: 5, total: 5, rate: 1 },
  { label: 'claude · sonnet-5-5', passed: 4, total: 6, rate: 0.67 },
  { label: 'openai · gpt-5', passed: 4, total: 5, rate: 0.8 }];
const byRole = [{ label: 'Worker', passed: 9, total: 11, rate: 0.82 },
  { label: 'Verifier', passed: 3, total: 3, rate: 1 }, { label: 'Architect', passed: 3, total: 4, rate: 0.75 }];
const trend = [0.55, 0.6, 0.58, 0.68, 0.66, 0.76, 0.81, 0.88]
  .map((rate, i) => ({ milestoneId: `m${23 + i}`, rate }));

const queue = { running: false, state: 'stopped', host: null, startedAt: null, milestoneId: null,
  branch: null, concurrency: 2, resumeAt: null, holding: [], activeRuns: [], pausedRuns: [] };

const efforts = ['low', 'medium', 'high', 'max'];
const model = (id, label, tier, locked = false) => ({ id, label, efforts, tier, locked });
const provider = (id, family, label, state, models, via = 'cli') => ({
  id, family, label, via, state, expiresAt: null, keySource: undefined, models, fetchedAt: ago(10)
});
const providers = [
  provider('claude-cli', 'claude', 'Claude CLI', 'connected', [model('claude-opus-5-5', 'Opus 5.5', 3),
    model('claude-sonnet-5-5', 'Sonnet 5.5', 2), model('claude-haiku-5-5', 'Haiku 5.5', 1)]),
  provider('claude-api', 'claude', 'Claude API', 'signed-out', [], null),
  provider('codex-cli', 'openai', 'Codex CLI', 'signed-out', [model('gpt-5', 'GPT-5', 3, true)], null),
  provider('openai-api', 'openai', 'OpenAI API', 'signed-out', [], null),
  provider('gemini-cli', 'gemini', 'Gemini CLI', 'connected', [{ ...model('gemini-2.5-pro', '2.5 Pro', 3),
    efforts: null }, { ...model('gemini-2.5-flash', '2.5 Flash', 1), efforts: null }]),
  provider('gemini-api', 'gemini', 'Gemini API', 'signed-out', [], null),
  provider('antigravity-cli', 'antigravity', 'Antigravity CLI', 'not-installed', [], null)
];

const role = (provider, model, effort) => ({ provider, model, effort });
const settings = {
  roles: { architect: role('claude-cli', 'claude-opus-5-5', 'high'),
    pm: role('claude-cli', 'claude-sonnet-5-5', 'medium'), worker: role('codex-cli', 'gpt-5', 'medium'),
    verifier: role('gemini-cli', 'gemini-2.5-pro', 'low'), explorer: role('claude-cli', 'claude-haiku-5-5', 'low'),
    documenter: role('claude-cli', 'claude-haiku-5-5', 'low'), researcher: role('claude-cli', null, null),
    triage: role('claude-cli', null, null) },
  routing: { allowStrongerModel: true }, limits: { cooldownMinutes: { default: 20 } },
  queue: { concurrency: 2 }, checks: { timeoutSeconds: 120, fullSuiteGateSeconds: 900, archiveSuiteMinutes: 30 },
  review: { timeoutSeconds: 120 },
  benchmarks: { minRate: 5, fewTasks: 10,
    targets: { firstTryRate: 0.8, fixAttempts: 1.5, minutesToVerified: 12, scopeViolations: 0 } },
  activity: { retainDays: 14, retainMegabytes: 100 },
  studio: { home: { tiles: null, density: 'comfortable' } }
};
const issues = [{ role: 'worker', model: 'gpt-5', provider: 'codex-cli', helpUrl: 'docs/provider-clis.md#openai-access',
  message: "You can't use openai · gpt-5. nativ found no OpenAI subscription or API key on this machine.",
  fallback: { provider: 'claude-cli', model: 'claude-sonnet-5-5' } }];

const action = (id, label, recommended = false) => ({ id, label, recommended });
const card = (id, kind, prov, model, roles, taskIds, message, actions) => ({
  id, kind, provider: prov, model, roles, runIds: [], taskIds, message, actions,
  raisedAt: at('14:32'), resolvedAt: null
});
const cards = [
  card('att-1', 'provider_auth', 'claude-cli', null, ['worker', 'architect'], ['task-241'],
    "Your Claude sign-in expired at 14:32. 2 agents are paused: worker on task-241 and the architect. "
    + "Their work is saved, and this doesn't count as a failed try.",
  [action('sign_in', 'Sign in again', true), action('move_provider', 'Move both to Gemini')]),
  card('att-2', 'locked_model', 'codex-cli', 'gpt-5', ['worker'], ['task-240'],
    'Worker on task-240 is set to an OpenAI model, but no OpenAI sign-in was found.',
    [action('use_fallback', 'Run on Claude', true), action('sign_in', "I'll sign in")])
];
const escalation = { id: 'esc-1', taskId: 'task-243', status: 'pending_review', timestamp: ago(40),
  reason: 'The plan removes the old sessions column. Saved logins from before today would be lost.',
  proposedPatch: { op: 'DROP', path: 'users.columns.sessions' } };

const lesson = (n, insight, who, id) => ({ id: `ln-${n}`, status: 'proposed', insight, role: 'worker',
  taskId: id, proposedBy: who, createdAt: ago(60 + n) });
const learnings = [
  lesson(1, 'Studio tests must stub the clock for the usage ring', 'worker', 'task-238'),
  lesson(2, 'Shared renderers live in shell/, never inside a page', 'worker', 'task-240'),
  lesson(3, 'Keep tile titles short so they fit on one line', 'worker', 'task-239'),
  lesson(4, 'Fixtures use a fixed clock and sample data', 'worker', 'task-237')
];
const change = (n, taskId, body, reason, by) => ({ id: `pc-${n}`, status: 'proposed', taskId, change: body,
  reason, proposedBy: by, createdAt: ago(50 + n), seen: '', check: { ok: true, reason: null },
  effects: { rewired: [] } });
const planChanges = [
  change(1, 'task-242', { addDependencies: ['task-243'] },
    'Run task-242 after task-243 so docs describe the final page', 'project manager'),
  change(2, 'task-304', { notes: 'Add a fix task for the flaky gate-events test' },
    'Add a fix task for the flaky gate-events test', 'verifier')
];
const digest = Array.from({ length: 12 }, (_, i) => ({ id: `rd-${i + 1}`, at: ago(600 - i * 10),
  kind: 'style', ref: `rule-${i + 1}`, summary: `Auto-decision ${i + 1} (reversible)`, decision: 'applied',
  decider: { kind: 'rule', rule: `rule-${i + 1}` }, undo: {} }));

const spendDays = [0.6, 0.8, 0.5, 1.24, 0.88, 0.68, 0.4];
const spend = {
  weekUsd: 5.1, highestDay: { day: day(3), usd: 1.24 }, unpricedEvents: 0,
  days: spendDays.map((usd, i) => ({ day: day(6 - i), usd }))
};
const mix = { since: at('00:00'), notRecorded: 0, providers: [{ provider: 'claude', steps: 58, share: 0.58 },
  { provider: 'openai', steps: 27, share: 0.27 }, { provider: 'gemini', steps: 15, share: 0.15 }] };
const tree = (id, ok, reason = null) => ({ path: `/work/${id}`, head: 'abc1234', branch: `agent/${id}`,
  isAgentWorktree: true, taskId: id, taskStatus: ok ? 'completed' : 'in_progress', mergeEligible: ok,
  mergeBlockedReason: reason });
const message = { id: 'msg-1', at: at('15:09'), from: 'owner', deliveredAt: at('15:11'), deliveredStep: 6,
  via: 'studio', text: 'Use the shared lane renderer, don’t copy it into the page.' };
const homeTiles = ['agents', 'usage', 'first', 'milestone', 'spend', 'mix', 'feed'];

export function baseAnswers() {
  const summary = (url) => ({ ok: true, measures, notRecorded: 28, trend, suggestion: null,
    rows: url.searchParams.get('by') === 'role' ? byRole : byModel });
  return {
    '/api/pipeline/status': { ok: true, pipeline },
    '/api/pipeline/tasks': { ok: true, projectName: null, overallStatus: 'in_progress',
      activeMilestoneId: 'm30', milestones },
    '/api/pipeline/tasks/runs': { ok: true, runs },
    '/api/pipeline/tasks/logs': { ok: true, taskId: 'task-241', runId: 'run-241', status: 'running',
      totalBytes: 0, log: '', truncated: false },
    '/api/pipeline/telemetry/detailed': { ok: true, summary: { totalTasksCompleted: 4 }, taskBreakdowns },
    '/api/pipeline/escalations': { ok: true, escalations: [escalation] },
    '/api/pipeline/worktrees': { ok: true, worktrees: [tree('task-241', false), tree('task-240', false),
      tree('task-239', true)] },
    '/api/pipeline/benchmarks': { ok: true, report: null },
    '/api/pipeline/benchmarks/summary': summary,
    '/api/pipeline/triage/status': { ok: true, provider: 'claude-cli', model: 'claude-haiku-5-5',
      autoTriageEnabled: false, hasApiKey: false, stats: { totalEvaluated: 12, autoResolved: 12,
        escalatedToHuman: 0 } },
    '/api/pipeline/triage/evaluate': { ok: true, results: [] },
    '/api/pipeline/activity': { ok: true, cursor: null, windowMinutes: 60, lanes: [], events: [],
      truncated: false },
    '/api/pipeline/plan-changes': { ok: true, changes: planChanges, human: true },
    '/api/pipeline/session': { ok: true, human: true },
    '/api/pipeline/digest': { ok: true, entries: digest, unread: 12 },
    '/api/pipeline/learnings': { ok: true, learnings },
    '/api/pipeline/queue': { ok: true, queue },
    '/api/pipeline/usage': { ok: true, resetsAt: ago(-130), usage: { windowStart: ago(170),
      freshTokens: 62000, observedLimit: 100000, share: 0.62, basis: 'observed', lastHitAt: ago(400) } },
    '/api/pipeline/agents': { ok: true, agents, notRecorded: 0 },
    '/api/pipeline/providers': { ok: true, providers },
    '/api/pipeline/settings': { ok: true, settings, defaults: settings, issues },
    '/api/pipeline/inbox': (url) => ({ ok: true, agentStep: 7,
      messages: /241/.test(url.searchParams.get('agent') ?? '') ? [message] : [] }),
    '/api/pipeline/attention': { ok: true, cards },
    '/api/pipeline/studio/home': { ok: true, tiles: homeTiles, density: 'comfortable' },
    '/api/pipeline/studio/home/stats': { ok: true, spend, mix },
    '/api/status': { ok: true, connections: { dev: null, prod: null } }
  };
}

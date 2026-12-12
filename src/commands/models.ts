import path from 'node:path';
import { loadSettings } from '../core/settings/load.js';
import { ROLES, type SettingsRole } from '../core/settings/schema.js';
import { checkRoleModels, type RoleIssue } from '../core/settings/role-check.js';
import { resolveRole, type ResolvedRole } from '../core/model-routing.js';
import { listModels, type DiscoveryDeps, type ModelList } from '../providers/discovery.js';
import { apiKeyVariable } from '../providers/access.js';
import { disconnect } from '../providers/connect.js';
import { loadPlan, resolveMainRoot, resolveState, statePath } from '../modules/state/index.js';
import { scoreTasksOf } from '../modules/gate/index.js';
import {
  readEvents, foldScorecard, recordedDoers, suggestModels, formatSuggestions,
} from '../modules/insights/index.js';
import { PROVIDER_IDS, type CurrentProviderId } from '../providers/types.js';

export interface ModelsOptions {
  refresh?: boolean;
  json?: boolean;
  deps?: DiscoveryDeps;
}

export interface ModelsReport {
  providers: Partial<Record<CurrentProviderId, ModelList>>;
  roles: Record<string, ResolvedRole>;
  issues: RoleIssue[];
}

const STATE_WORDS = {
  connected: 'connected',
  'signed-out': 'signed out',
  expired: 'sign-in expired',
  'not-installed': 'not installed',
  unreachable: 'could not be checked',
};

export async function buildModelsReport(root: string, options: ModelsOptions = {}) {
  const deps: DiscoveryDeps = { ...options.deps, refresh: options.refresh, fresh: options.refresh };
  const providers: ModelsReport['providers'] = {};
  for (const id of PROVIDER_IDS) providers[id] = await listModels(root, id, deps);
  const access = Object.fromEntries(
    Object.entries(providers).map(([id, list]) => [id, list.access]),
  );
  const roles = {} as Record<SettingsRole, ResolvedRole>;
  for (const role of ROLES) roles[role] = resolveRole(root, role);
  const issues = checkRoleModels(loadSettings(root), access, providers);
  return { providers, roles, issues } as ModelsReport;
}

function keyLines(access: ModelList['access']): string[] {
  const sources = access.sources ?? {};
  return Object.entries(sources).map(([name, from]) => {
    if (from === 'system credential store unavailable') {
      const variable = apiKeyVariable(access.id) ?? 'the NATIV_ variable';
      return `  system credential store unavailable; set ${variable} instead`;
    }
    if (from === 'system credential store') return '  key saved in system credential store';
    return `  key ${name} found in ${from}`;
  });
}

function providerLines(id: string, list: ModelList): string[] {
  const lines = [`${id}: ${STATE_WORDS[list.access.state]}`];
  lines.push(...keyLines(list.access));
  if (list.listError) lines.push(`  could not list models: ${list.listError}`);
  for (const model of list.models) {
    const efforts = model.efforts ? model.efforts.join('/') : 'none';
    const tier = model.tier === null ? '-' : String(model.tier);
    const lock = model.locked ? ' (locked)' : '';
    lines.push(`  ${model.id}  efforts: ${efforts}  tier: ${tier}${lock}`);
  }
  return lines;
}

function roleLine(role: string, resolved: ResolvedRole): string {
  const model = resolved.model ?? 'provider default';
  return `  ${role}: ${resolved.provider}, ${model}, effort ${resolved.effort ?? 'default'}`;
}

export function formatModelsReport(report: ModelsReport): string {
  const lines = ['Providers'];
  for (const [id, list] of Object.entries(report.providers)) lines.push(...providerLines(id, list));
  lines.push('', 'Roles');
  for (const [role, resolved] of Object.entries(report.roles)) lines.push(roleLine(role, resolved));
  for (const issue of report.issues) {
    lines.push('', issue.message);
    if (!issue.fallback) continue;
    lines.push(`  Suggestion: use ${issue.fallback.model} on ${issue.fallback.provider}.`);
  }
  return lines.join('\n');
}

export async function runModels(targetDirArg?: string, options: ModelsOptions = {}) {
  const root = path.resolve(targetDirArg || process.cwd());
  const report = await buildModelsReport(root, options);
  console.log(options.json ? JSON.stringify(report, null, 2) : formatModelsReport(report));
}

export async function runModelsDisconnect(provider: string, targetDirArg?: string) {
  const root = path.resolve(targetDirArg || process.cwd());
  if (!PROVIDER_IDS.includes(provider as CurrentProviderId)) {
    console.error(`Unknown provider: ${provider}`);
    process.exitCode = 1;
    return;
  }
  const result = await disconnect(root, provider as CurrentProviderId);
  console.log(result.message);
  if (!result.ok) process.exitCode = 1;
}

export interface ModelsSuggestOptions {
  role?: string;
  kind?: string;
  json?: boolean;
}

// Read-only: folds the scorecard and prints advice; never writes config or plan.
export async function runModelsSuggest(targetDirArg?: string, options: ModelsSuggestOptions = {}) {
  const root = resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
  const plan = loadPlan(statePath(resolveState(root), 'plan'));
  if (!plan) {
    console.error('No master plan found');
    process.exitCode = 1;
    return;
  }
  const kinds = new Map(plan.milestones.flatMap((m) => m.tasks.map((t) => [t.id, t.verificationKind])));
  const { minRate, fewTasks } = loadSettings(root).benchmarks;
  const { tasks } = foldScorecard(
    readEvents(root).events, scoreTasksOf(plan), 'both', recordedDoers(root), { minRate, fewTasks },
  );
  const attempts = tasks.map((t) => ({
    role: t.doer.role === 'main' ? 'pm' : t.doer.role,
    model: t.doer.model,
    kind: kinds.get(t.taskId) ?? 'unspecified',
    firstTry: t.firstTry,
    costUsd: t.costUsd,
  }));
  const rows = suggestModels(attempts, { role: options.role, kind: options.kind });
  console.log(options.json ? JSON.stringify(rows, null, 2) : formatSuggestions(rows));
}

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
  readEvents, foldScorecard, recordedDoers, suggestModels, formatSuggestions, type SuggestRow,
} from '../modules/insights/index.js';
import { refuseNonOwner, printChange } from './settings.js';
import { setSetting } from '../modules/settings/index.js';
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

function suggestionRows(root: string, options: ModelsSuggestOptions): SuggestRow[] | null {
  const plan = loadPlan(statePath(resolveState(root), 'plan'));
  if (!plan) return null;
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
  return suggestModels(attempts, { role: options.role, kind: options.kind });
}

// Read-only: folds the scorecard and prints advice; never writes config or plan.
export async function runModelsSuggest(targetDirArg?: string, options: ModelsSuggestOptions = {}) {
  const root = resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
  const rows = suggestionRows(root, options);
  if (!rows) {
    console.error('No master plan found');
    process.exitCode = 1;
    return;
  }
  console.log(options.json ? JSON.stringify(rows, null, 2) : formatSuggestions(rows));
}

export interface ModelsSetOptions {
  provider?: string;
  model?: string;
  effort?: string;
  suggested?: boolean;
  json?: boolean;
  interactive?: boolean;
}

function failSet(message: string): void {
  console.error(message);
  process.exitCode = 1;
}

// The worker role runs task doers, which the scorecard records under their own role names.
export function pickSuggestedModel(rows: SuggestRow[], role: string): string | null {
  const known = ROLES as readonly string[];
  const matches = (r: SuggestRow) => (role === 'worker' ? !known.includes(r.role) : r.role === role);
  const picks = rows.filter(matches).flatMap((r) => (r.suggestion ? [r.suggestion] : []));
  picks.sort((a, b) => b.attempts - a.attempts);
  return picks[0]?.model ?? null;
}

function roleUpdates(root: string, role: string, options: ModelsSetOptions): [string, string][] {
  const updates: [string, string][] = [];
  if (options.provider) updates.push(['provider', options.provider]);
  if (options.model) updates.push(['model', options.model]);
  if (options.effort) updates.push(['effort', options.effort]);
  if (!options.suggested) return updates;
  const model = pickSuggestedModel(suggestionRows(root, {}) ?? [], role);
  if (model) updates.push(['model', model]);
  else console.log(`No suggested model for ${role}: not enough scored tasks pass first try.`);
  return updates;
}

// Owner only: a shortcut for settings set roles.<role>.<field>.
export function runModelsSet(role: string, targetDirArg?: string, options: ModelsSetOptions = {}) {
  if (refuseNonOwner('nativ models set', options.interactive)) return;
  if (!(ROLES as readonly string[]).includes(role)) {
    failSet(`Unknown role ${role}. Roles: ${ROLES.join(', ')}.`);
    return;
  }
  const root = resolveMainRoot(path.resolve(targetDirArg || process.cwd()));
  const updates = roleUpdates(root, role, options);
  if (!updates.length) {
    if (!options.suggested) failSet('Give --provider, --model, --effort or --suggested.');
    return;
  }
  try {
    for (const [field, value] of updates) {
      printChange(setSetting(root, `roles.${role}.${field}`, value), options.json);
    }
  } catch (err) {
    failSet((err as Error).message);
  }
}

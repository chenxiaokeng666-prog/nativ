import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { resolveState, statePath } from '../modules/state/index.js';
import { spawnSync } from 'node:child_process';
import { loadEnforcementMode, parseJsonLoose } from '../core/enforcement.js';
import { resolveProjectRoot } from '../core/root-resolver.js';
import { applySetup, defaultHasBinary, planSetup, type SetupOptions } from '../core/setup-assets.js';
import { createProviders, providerCooldownRemaining } from '../providers/index.js';
import { checkCliHooks, checkHarnessIntegrity } from '../core/harness-integrity.js';
import { findGenericKeys, genericKeyMessage } from '../core/generic-key-check.js';
import type { ProviderDeps } from '../providers/index.js';
import { SETUP_CLI_BINARIES } from '../core/setup/types.js';
import { ANTIGRAVITY_HOOK_KEY, firstToken } from '../core/setup/antigravity-hooks.js';
import { checkAccess, type AccessResult } from '../providers/access.js';
import { PROVIDER_IDS } from '../providers/types.js';
import { loadSettings } from '../core/settings/load.js';
import { checkRoleModels, type AccessMap } from '../core/settings/role-check.js';

export type { CheckStatus } from '../core/harness-integrity.js';
import type { CheckStatus } from '../core/harness-integrity.js';

export interface DoctorCheck {
  id: string;
  status: CheckStatus;
  message: string;
  /** True when `nativ doctor --fix` (which runs setup) can repair it. */
  fixable?: boolean;
}

export interface DoctorReport {
  ok: boolean;
  root: string;
  fixed: string[];
  checks: DoctorCheck[];
}

export interface DoctorOptions extends SetupOptions {
  fix?: boolean;
  json?: boolean;
  /** Also ask Claude Code itself (`claude mcp list`, a few seconds) whether the nativ server connects and is not shadowed. */
  deep?: boolean;
  /** Returns the text of `claude mcp list`, or null when it could not run; injectable for tests. */
  mcpList?: (cwd: string) => string | null;
  /** Runs `<command> --version`; injectable so tests need no real binaries. */
  runVersion?: (command: string, args: string[]) => { ok: boolean; output: string };
  providerDeps?: ProviderDeps;
}

function defaultRunVersion(command: string, args: string[]): { ok: boolean; output: string } {
  try {
    // The Windows shims (nativ.cmd, npx.cmd) only start through a shell.
    const result = spawnSync(command, [...args, '--version'], { encoding: 'utf8', timeout: 20_000, shell: process.platform === 'win32' });
    return { ok: result.status === 0, output: `${result.stdout ?? ''}${result.stderr ?? ''}`.trim().split(/\r?\n/)[0] ?? '' };
  } catch (err) {
    return { ok: false, output: err instanceof Error ? err.message : String(err) };
  }
}

function defaultMcpList(cwd: string): string | null {
  try {
    const result = spawnSync('claude', ['mcp', 'list'], { cwd, encoding: 'utf8', timeout: 60_000, shell: process.platform === 'win32' });
    return result.status === 0 ? `${result.stdout ?? ''}` : null;
  } catch {
    return null;
  }
}

/**
 * Reads Claude Code's own view of the nativ MCP server. A `nativ` server registered in the user's local or
 * user scope silently shadows the project's `.mcp.json`, so setup can succeed while Claude runs something else.
 */
export function analyzeMcpList(text: string): DoctorCheck[] {
  const checks: DoctorCheck[] = [];
  const line = text.split(/\r?\n/).find((l) => /^nativ:/.test(l.trim()));
  if (!line) {
    checks.push({ id: 'mcp-listed', status: 'warn', message: 'Claude Code does not list a "nativ" MCP server here. Check that the project .mcp.json is approved (enabledMcpjsonServers) and the workspace is trusted.' });
  } else if (/Connected/.test(line)) {
    checks.push({ id: 'mcp-connected', status: 'ok', message: `Claude Code connects to the nativ MCP server (${line.replace(/\s+-\s+.*$/, '').trim()})` });
  } else if (/Pending approval/i.test(line)) {
    // A new project's .mcp.json is not started until the user approves it. That is the expected first state.
    checks.push({ id: 'mcp-pending', status: 'warn', message: 'The nativ MCP server is waiting for your approval. Open `claude` in this folder and approve it; nothing is wrong with the setup.' });
  } else if (/Needs authentication/i.test(line)) {
    checks.push({ id: 'mcp-auth', status: 'warn', message: `Claude Code says the nativ MCP server needs authentication: ${line.trim()}` });
  } else {
    checks.push({ id: 'mcp-connected', status: 'fail', message: `Claude Code lists the nativ MCP server but it is not connected: ${line.trim()}` });
  }
  // eslint-disable-next-line no-control-regex
  const plain = text.replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '');
  const conflict = /Server "nativ" is defined in multiple scopes[^\n]*/.exec(plain);
  if (conflict) {
    checks.push({
      id: 'mcp-scope-conflict',
      status: 'warn',
      message: `${conflict[0].trim()} The other scope wins over the project .mcp.json. Remove the one you do not want, e.g. \`claude mcp remove nativ -s local\`.`,
    });
  }
  return checks;
}

const AGY_EVENTS: Record<string, string> = {
  SessionStart: 'context',
  PreToolUse: 'check',
  PostToolUse: 'event',
  PreInvocation: 'inbox',
  Stop: 'inbox',
};
const AGY_FIX = 'Run `nativ update --cli antigravity`';

function agyCommands(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const nested = (item: any): unknown[] => [item?.command, ...(item?.hooks ?? []).map((h: any) => h?.command)];
  return value.flatMap(nested).filter((c): c is string => typeof c === 'string');
}

function agyWarn(message: string): DoctorCheck[] {
  return [{ id: 'hooks:antigravity', status: 'warn', message: `Antigravity: ${message}` }];
}

/** Antigravity (agy): the nativ key in .agents/hooks.json, switched on, with each event. No agy: no finding. */
export function checkAntigravityHooks(root: string, hasBinary: (name: string) => boolean): DoctorCheck[] {
  if (!hasBinary(SETUP_CLI_BINARIES.antigravity)) return [];
  let entry: any;
  try {
    const text = fs.readFileSync(path.join(root, '.agents', 'hooks.json'), 'utf8');
    entry = (parseJsonLoose(text) as Record<string, any>)[ANTIGRAVITY_HOOK_KEY];
  } catch {
    return agyWarn(`.agents/hooks.json is missing or unreadable. ${AGY_FIX}.`);
  }
  if (!entry) return agyWarn(`the nativ hook entry is missing. ${AGY_FIX}.`);
  if (entry.enabled === false) {
    return agyWarn(`the nativ hooks are switched off, so Antigravity ignores them. ${AGY_FIX} to turn them on.`);
  }
  const hasKind = (event: string, kind: string): boolean =>
    agyCommands(entry[event]).some((c) => new RegExp(`hook ${kind}\\b`).test(c));
  const missing = Object.entries(AGY_EVENTS).filter(([e, k]) => !hasKind(e, k)).map(([e]) => e);
  if (missing.length) return agyWarn(`nativ hooks missing for ${missing.join(', ')}. ${AGY_FIX}.`);
  const relative = Object.keys(AGY_EVENTS).some((e) =>
    agyCommands(entry[e]).some((c) => !path.isAbsolute(firstToken(c))));
  if (relative) {
    return agyWarn(`a nativ hook command is not an absolute path, so it may not run. ${AGY_FIX}.`);
  }
  return [{ id: 'hooks:antigravity', status: 'ok', message: 'Antigravity: nativ hooks present and on' }];
}

function accessLine(result: AccessResult): string {
  const via = result.via ? ` via ${result.via}` : '';
  const expires = result.expiresAt ? `, expires ${result.expiresAt}` : '';
  return `${result.id}: ${result.state}${via}${expires}`;
}

/** Reports each provider's access, then a warning per role locked to a provider without access. */
async function accessChecks(root: string, options: DoctorOptions): Promise<DoctorCheck[]> {
  const checks: DoctorCheck[] = [];
  const access: AccessMap = {};
  for (const id of PROVIDER_IDS) {
    const result = await checkAccess(root, id, { ...options.providerDeps, readOnly: true });
    access[id] = result;
    checks.push({ id: `access:${id}`, status: 'info', message: accessLine(result) });
  }
  let issues;
  try {
    issues = checkRoleModels(loadSettings(root), access, {});
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    checks.push({ id: 'roles-settings', status: 'warn', message: `Locked roles were not checked: ${why}` });
    return checks;
  }
  for (const issue of issues) {
    checks.push({ id: `locked:${issue.role}`, status: 'warn', message: issue.message });
  }
  return checks;
}

const LEGACY_KEYS = [
  { key: ['providers'], replacement: 'roles.<role>.provider', kind: 'read as a fallback' },
  { key: ['models'], replacement: 'roles.<role>.model', kind: 'read as a fallback' },
  { key: ['workerModels'], replacement: 'roles.worker.model', kind: 'ignored' },
  { key: ['review', 'models'], replacement: 'roles.<role>.model', kind: 'ignored' },
  { key: ['queue', 'checkModel'], replacement: 'roles.verifier.model', kind: 'ignored' },
  { key: ['queue', 'fixModel'], replacement: 'roles.worker.model', kind: 'ignored' },
];

function readConfig(root: string): Record<string, unknown> | null {
  const file = statePath(resolveState(root), 'config');
  if (!fs.existsSync(file)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

/** Names each legacy settings key found in .nativ/config.json and the key that replaces it. */
function legacyKeyChecks(root: string): DoctorCheck[] {
  const config = readConfig(root);
  if (!config) return [];
  const checks: DoctorCheck[] = [];
  for (const { key, replacement, kind } of LEGACY_KEYS) {
    let node: unknown = config;
    for (const part of key) {
      node = node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined;
    }
    if (node === undefined) continue;
    const name = key.join('.');
    checks.push({
      id: `legacy-key:${name}`,
      status: 'warn',
      message: `${name} in .nativ/config.json is ${kind}. Use ${replacement} instead.`,
    });
  }
  return checks;
}

/** Collects every check without changing anything. */
export async function collectChecks(root: string, options: DoctorOptions = {}): Promise<DoctorCheck[]> {
  const checks: DoctorCheck[] = [];
  const add = (id: string, status: CheckStatus, message: string, fixable = false) => checks.push({ id, status, message, fixable });
  const hasBinary = options.hasBinary ?? defaultHasBinary;
  const runVersion = options.runVersion ?? defaultRunVersion;

  const planFile = statePath(resolveState(root), 'plan');
  if (!fs.existsSync(planFile)) {
    add('project', 'fail', 'No .ai/master_plan.json. Run `nativ init` first.');
  } else {
    try {
      parseJsonLoose(fs.readFileSync(planFile, 'utf8'));
      add('project', 'ok', '.ai/ workflow found');
    } catch (err) {
      // Enforcement cannot see the active task in a plan it cannot read, so this must never be a quiet state.
      add('project', 'fail', `.ai/master_plan.json cannot be parsed (${err instanceof Error ? err.message : String(err)}). Role enforcement cannot see the active task until it is fixed.`);
    }
  }

  // Claude Code itself
  if (hasBinary('claude')) {
    const version = runVersion('claude', []);
    add('claude', version.ok ? 'ok' : 'warn', version.ok ? `Claude Code found (${version.output})` : 'The claude executable is on PATH but did not run.');
  } else {
    add('claude', 'warn', 'Claude Code (`claude`) is not on PATH. Install it from https://claude.com/claude-code; nativ still works without it for the CLI.');
  }

  // How the generated config will start nativ
  const plan = planSetup(root, options);
  const invocation = plan.invocation;
  const cli = [invocation.command, ...invocation.prefixArgs];
  if (!invocation.portable) {
    add('cli-portable', 'warn', 'The nativ command points at an absolute path on this machine. Install nativ globally or run `nativ setup --command "npx -y @njeybe/nativ"`.');
  }
  const version = runVersion(invocation.command, invocation.prefixArgs);
  add('cli-runs', version.ok ? 'ok' : 'fail', version.ok ? `\`${cli.join(' ')}\` runs (${version.output})` : `\`${cli.join(' ')}\` does not run: ${version.output || 'no output'}. The hooks and MCP server would fail.`);

  // Generated assets: whatever setup would still change is drift
  for (const change of plan.changes) {
    if (change.path === '.gitignore' && change.action !== 'unchanged') {
      const what = change.action === 'created' ? 'has no' : 'has an outdated';
      add('gitignore', 'warn', `.gitignore ${what} nativ block, so generated files may be committed by accident`, true);
    } else if (change.action === 'created') add(`asset:${change.path}`, 'fail', `${change.path} is missing`, true);
    else if (change.action === 'updated') add(`asset:${change.path}`, 'warn', `${change.path} is out of date${change.detail ? ` (${change.detail})` : ''}`, true);
    else if (change.action === 'skipped') add(`asset:${change.path}`, 'warn', `${change.path}: ${change.detail ?? 'not managed by nativ'}`);
    else if (change.detail) add(`asset:${change.path}`, 'info', `${change.path}: ${change.detail}`);
  }
  if (plan.gitRmCommand) add('gitignore-tracked', 'info', `nativ files are already tracked by git. To stop tracking them, run: ${plan.gitRmCommand}`);
  if (!plan.changes.some((c) => c.action === 'created' || c.action === 'updated')) add('assets', 'ok', 'MCP server, hooks, permissions, agents and directives are in place');

  // Claude Code's own view (opt-in: it connects to every configured MCP server)
  if (options.deep && hasBinary('claude')) {
    const listing = (options.mcpList ?? defaultMcpList)(root);
    if (listing === null) add('mcp-listed', 'warn', '`claude mcp list` could not run, so the live MCP connection was not checked.');
    else for (const c of analyzeMcpList(listing)) checks.push(c);
  }

  // Trust: Claude Code ignores a project's permissions.allow (and may skip its hooks) until the folder is trusted
  add('trust', 'info', 'Open Claude Code in this folder once and accept the trust dialog, otherwise project permissions.allow entries are ignored.');

  // Enforcement
  const mode = loadEnforcementMode(root);
  add('enforcement', mode === 'off' ? 'warn' : 'ok', mode === 'off' ? 'Role enforcement is off: nothing stops an agent editing outside its task.' : `Role enforcement is ${mode}`);

  // The harness itself: guardrail overrides, secrets in agent-read files, role guides, waiting lessons
  for (const f of checkHarnessIntegrity(root, { templatesDir: options.templatesDir })) add(f.id, f.status, f.message);

  // nativ hooks on every installed CLI
  for (const f of checkCliHooks(root, hasBinary)) add(f.id, f.status, f.message);
  for (const f of checkAntigravityHooks(root, hasBinary)) add(f.id, f.status, f.message);

  // Providers
  const providers = createProviders(options.providerDeps);
  const usable: string[] = [];
  for (const [id, provider] of Object.entries(providers)) {
    const cooling = providerCooldownRemaining(root, id as keyof typeof providers);
    if (provider.hasCredentials(root) && !cooling) usable.push(id);
    else if (cooling) add(`provider:${id}`, 'info', `${id} is cooling down after a limit (${Math.ceil(cooling / 60_000)} min left)`);
  }
  if (usable.length) add('providers', 'ok', `Triage can use: ${usable.join(', ')}`);
  else {
    add(
      'providers',
      'warn',
      'No AI provider is available for triage (sign in to Claude Code '
        + 'or set NATIV_GEMINI_API_KEY). The offline rules engine will be used.',
    );
  }

  for (const c of await accessChecks(root, options)) checks.push(c);
  for (const c of legacyKeyChecks(root)) checks.push(c);

  const generic = findGenericKeys(root);
  if (generic.length) add('generic-keys', 'warn', genericKeyMessage(generic));

  return checks;
}

export async function runDoctor(
  targetDirArg?: string,
  options: DoctorOptions = {},
): Promise<DoctorReport> {
  const root = resolveProjectRoot(targetDirArg);
  const fixed: string[] = [];

  if (options.fix) {
    const before = (await collectChecks(root, options)).filter((c) => c.fixable);
    if (before.length) {
      const result = applySetup(root, options);
      for (const change of result.changes) if (change.action === 'created' || change.action === 'updated') fixed.push(change.path);
    }
  }

  const checks = await collectChecks(root, options);
  const report: DoctorReport = { ok: !checks.some((c) => c.status === 'fail'), root, fixed, checks };

  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(pc.bold(pc.cyan('\nnativ doctor')) + pc.dim(`  ${root}`));
    const paint: Record<CheckStatus, (s: string) => string> = { ok: pc.green, warn: pc.yellow, fail: pc.red, info: pc.dim };
    const mark: Record<CheckStatus, string> = { ok: '✔', warn: '⚠', fail: '✖', info: '·' };
    for (const c of checks) console.log(paint[c.status](`  ${mark[c.status]} ${c.message}`) + (c.fixable && !options.fix ? pc.dim('  (fixable)') : ''));
    if (fixed.length) console.log(pc.green(`\n✔ Repaired: ${fixed.join(', ')}`));
    const fixable = checks.filter((c) => c.fixable).length;
    console.log(
      report.ok
        ? pc.green(`\n✔ Healthy${checks.some((c) => c.status === 'warn') ? ' (with warnings)' : ''}.\n`)
        : pc.red(`\n✖ Problems found.${fixable ? ' Run `nativ doctor --fix` to repair what can be repaired.' : ''}\n`),
    );
  }
  if (!report.ok) process.exitCode = 1;
  return report;
}

// Risk ranking: orders the files an evidence pack covers so a reviewer reads the riskiest first.
// Every point comes from a fact nativ already recorded or a file path rule; no model is asked.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { isSecretPath, matchesTarget, normalizeSlashes } from '../modules/state/index.js';
import { taskChanges } from '../modules/insights/index.js';
import { isProtectedContractPath } from '../modules/guards/index.js';
import type { EvidencePack, EvidenceTask } from './evidence.js';

const run = promisify(execFile);

export const RISK_FORMAT_VERSION = 1;

export type RiskLevel = 'high' | 'medium' | 'low';

export type RiskReasonCode =
  | 'drift' | 'finding' | 'guard' | 'outside_scope' | 'untargeted'
  | 'secret' | 'contract_state' | 'agent_config' | 'agent_instructions' | 'security' | 'database' | 'ci'
  | 'dependencies' | 'size' | 'no_test'
  | 'gate_skipped' | 'gate_failed' | 'no_gate' | 'verdict_fail' | 'verdict_stale' | 'no_verdict';

export interface RiskReason {
  code: RiskReasonCode;
  /** Points this reason adds to the file's score. */
  weight: number;
  text: string;
  /** The task the reason came from; absent for path rules. */
  task?: string;
}

export interface RiskFile {
  path: string;
  score: number;
  level: RiskLevel;
  /** Listed tasks whose changes include this file. */
  tasks: string[];
  /** Lines added and removed; absent when git could not count them. */
  added?: number;
  removed?: number;
  reasons: RiskReason[];
}

export interface RiskSummary { high: number; medium: number; low: number }

/** Scores at or above these thresholds are high or medium; anything lower is low. */
export const RISK_THRESHOLDS = { high: 6, medium: 3 } as const;

export const RISK_WEIGHTS: Record<RiskReasonCode, number> = {
  drift: 5,
  finding: 3, // high findings count 5, low ones 1; see findingWeight
  guard: 3,
  outside_scope: 3,
  untargeted: 3,
  secret: 5,
  contract_state: 4,
  agent_config: 4,
  agent_instructions: 2,
  security: 3,
  database: 3,
  ci: 2,
  dependencies: 2,
  size: 1, // 2 at LARGE_CHANGE lines
  no_test: 1,
  gate_skipped: 3,
  gate_failed: 3,
  no_gate: 1,
  verdict_fail: 2,
  verdict_stale: 1,
  no_verdict: 1,
};

const MEDIUM_CHANGE = 100;
const LARGE_CHANGE = 300;

export type FileKind = 'code' | 'test' | 'docs' | 'lock' | 'other';

const TEST_RE = /(^|\/)(__tests__|tests?|spec|specs|e2e)\/|\.(test|spec)\.[^/]+$|_test\.(go|py)$|(^|\/)test_[^/]+\.py$/i;
const DOC_RE = /\.(md|mdx|markdown|txt|rst|adoc)$|^docs\//i;
const LOCK_RE = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|Cargo\.lock|go\.sum|poetry\.lock|uv\.lock|Pipfile\.lock|Gemfile\.lock|composer\.lock)$/;
const CODE_RE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py|go|rs|java|kt|kts|rb|php|cs|swift|c|cc|cpp|h|hpp|scala|sql|vue|svelte|sh|ps1)$/i;
const SECURITY_RE = /(^|[/._-])(auth|authn|authz|oauth|saml|sso|login|logout|session|token|jwt|passwords?|passwd|crypto|encrypt|secrets?|permissions?|acl|rbac|security|csrf|cors|sanitiz\w*)([/._-]|$)/i;
const DATABASE_RE = /(^|\/)(migrations?|migrate)\/|schema\.prisma$|\.sql$|(^|\/)schema\.(rb|ts|js|py)$/i;
const CI_RE = /^\.github\/workflows\/|^\.gitlab-ci\.yml$|^\.circleci\/|(^|\/)Dockerfile[^/]*$|(^|\/)docker-compose[^/]*\.ya?ml$|\.tf$|(^|\/)(k8s|helm|deploy)\//i;
const DEPS_RE = /(^|\/)(package\.json|requirements[^/]*\.txt|pyproject\.toml|setup\.py|go\.mod|Cargo\.toml|Gemfile|pom\.xml|build\.gradle(\.kts)?|composer\.json)$/;
// Files that decide which hooks, tools and permissions agents get: a change here can switch the guards off.
const AGENT_CONFIG_RE = /^(\.claude\/settings(\.local)?\.json|\.cursor\/hooks\.json|\.opencode\/plugins\/[^/]+|\.codex\/[^/]+|\.gemini\/settings\.json|\.nativ\/config\.json|\.mcp\.json)$/;
const AGENT_INSTRUCTIONS_RE = /^(AGENTS\.md|CLAUDE\.md|GEMINI\.md|WARP\.md|\.cursorrules|\.windsurfrules|\.clinerules|\.github\/copilot-instructions\.md)$|^(\.cursor|\.windsurf|\.roo|\.clinerules)\/rules?\/|^\.kiro\/steering\//;

export function fileKind(file: string): FileKind {
  if (LOCK_RE.test(file)) return 'lock';
  if (TEST_RE.test(file)) return 'test';
  if (DOC_RE.test(file)) return 'docs';
  if (CODE_RE.test(file)) return 'code';
  return 'other';
}

/** Reasons that follow from the path alone. */
export function pathReasons(file: string, root: string): RiskReason[] {
  const out: RiskReason[] = [];
  const add = (code: RiskReasonCode, text: string) => out.push({ code, weight: RISK_WEIGHTS[code], text });
  if (isSecretPath(file)) add('secret', 'Secret or key file');
  else if (isProtectedContractPath(file, root)) add('contract_state', 'nativ contract or state file');
  if (AGENT_CONFIG_RE.test(file)) add('agent_config', 'Agent hook or permission config: a change can turn guards off');
  if (AGENT_INSTRUCTIONS_RE.test(file)) add('agent_instructions', 'Agent instruction file');
  const kind = fileKind(file);
  if (kind !== 'test' && kind !== 'docs' && kind !== 'lock') {
    if (SECURITY_RE.test(file)) add('security', 'Security-sensitive area (auth, sessions, secrets, permissions)');
    if (DATABASE_RE.test(file)) add('database', 'Database migration or schema');
    if (CI_RE.test(file)) add('ci', 'CI, build or deploy config');
    if (DEPS_RE.test(file)) add('dependencies', 'Dependency manifest');
  }
  return out;
}

function findingWeight(severity: string): number {
  return severity === 'high' ? 5 : severity === 'low' ? 1 : RISK_WEIGHTS.finding;
}

/** Reasons about how the task's work was checked; they apply to its code and config files. */
export function taskReasons(t: EvidenceTask): RiskReason[] {
  const out: RiskReason[] = [];
  const add = (code: RiskReasonCode, text: string) => out.push({ code, weight: RISK_WEIGHTS[code], text, task: t.id });
  const last = t.gate.last;
  if (t.overrides.some((o) => o.action === 'complete --no-verify') || last?.skipped) {
    add('gate_skipped', `${t.id} skipped its verification gate`);
  } else if (last && !last.pass) add('gate_failed', `${t.id}'s last gate run failed`);
  else if (!last && t.status === 'completed') add('no_gate', `${t.id} has no gate run recorded`);
  const v = t.verdict;
  if (v?.result === 'fail' && !v.stale) add('verdict_fail', `The verifier failed ${t.id}`);
  else if (v?.stale) add('verdict_stale', `The verifier's verdict on ${t.id} predates its last completion`);
  else if (!v && t.status === 'completed') add('no_verdict', `No verifier verdict on ${t.id}`);
  return out;
}

export type LineStats = Map<string, { added: number; removed: number }>;

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await run('git', args, { cwd, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  return stdout;
}

/** Parses `git diff --numstat -z --no-renames`; binary files count as 0 lines. */
export function parseNumstatZ(text: string, into: LineStats = new Map()): LineStats {
  for (const rec of text.split('\0')) {
    const m = /^(-|\d+)\t(-|\d+)\t(.+)$/.exec(rec.replace(/^\n/, ''));
    if (!m) continue;
    const file = normalizeSlashes(m[3]);
    const prev = into.get(file);
    const added = m[1] === '-' ? 0 : Number(m[1]);
    const removed = m[2] === '-' ? 0 : Number(m[2]);
    // Two tasks can name the same file from different bases: keep the larger count.
    if (!prev || added + removed > prev.added + prev.removed) into.set(file, { added, removed });
  }
  return into;
}

/** Counts changed lines per file for the pack; files git cannot count are left out. */
export async function loadLineStats(root: string, pack: EvidencePack): Promise<LineStats> {
  const stats: LineStats = new Map();
  if (pack.branch) {
    try {
      parseNumstatZ(await git(root, ['diff', '--numstat', '-z', '--no-renames', `${pack.branch.base}...HEAD`, '--']), stats);
    } catch { /* counts are optional */ }
    return stats;
  }
  for (const t of pack.tasks) {
    const s = t.scope;
    if (!s.changed.length) continue;
    try {
      if (s.source === 'recorded' && s.base) {
        parseNumstatZ(await git(root, ['diff', '--numstat', '-z', '--no-renames', s.base, '--', ...s.changed]), stats);
      } else if (s.source === 'main' || s.source === 'worktree') {
        const live = await taskChanges(root, t.id);
        for (const f of live.files) {
          const file = normalizeSlashes(f.path);
          const prev = stats.get(file);
          if (!prev || f.added + f.removed > prev.added + prev.removed) stats.set(file, { added: f.added, removed: f.removed });
        }
      }
    } catch { /* counts are optional */ }
  }
  return stats;
}

const levelOf = (score: number): RiskLevel =>
  score >= RISK_THRESHOLDS.high ? 'high' : score >= RISK_THRESHOLDS.medium ? 'medium' : 'low';

function pushUnique(list: RiskReason[], r: RiskReason) {
  if (!list.some((x) => x.code === r.code && x.text === r.text)) list.push(r);
}

/**
 * Scores every file the pack covers. With --base the files are the branch diff, so a file no
 * listed task targets is flagged; otherwise they are each task's own changed files.
 */
export function rankRisk(root: string, pack: EvidencePack, stats: LineStats = new Map()): RiskFile[] {
  const files = new Map<string, { tasks: Set<string>; reasons: RiskReason[] }>();
  const entry = (file: string) => {
    let e = files.get(file);
    if (!e) files.set(file, (e = { tasks: new Set(), reasons: [] }));
    return e;
  };
  if (pack.branch) {
    for (const f of pack.branch.changed) entry(f);
    for (const f of pack.branch.outside) {
      pushUnique(entry(f).reasons, { code: 'untargeted', weight: RISK_WEIGHTS.untargeted, text: 'No listed task targets this file' });
    }
  }
  // A file belongs to a task when the task changed it or, on a branch diff, when the task targets it.
  for (const t of pack.tasks) {
    for (const f of t.scope.changed) if (!pack.branch || files.has(f)) entry(f).tasks.add(t.id);
    if (pack.branch) {
      for (const [f, e] of files) if (t.targetFiles.some((g) => matchesTarget(f, g))) e.tasks.add(t.id);
    }
  }

  for (const t of pack.tasks) {
    const mine = [...files].filter(([, e]) => e.tasks.has(t.id)).map(([f]) => f);
    const checks = taskReasons(t);
    for (const f of mine) {
      const e = entry(f);
      if (!pack.branch && t.scope.outside.includes(f)) {
        pushUnique(e.reasons, { code: 'outside_scope', weight: RISK_WEIGHTS.outside_scope, text: `Outside ${t.id}'s target files`, task: t.id });
      }
      const kind = fileKind(f);
      if (kind === 'code' || kind === 'other') for (const r of checks) pushUnique(e.reasons, r);
    }
    for (const i of t.drift.issues) {
      if (!i.file) continue;
      const f = normalizeSlashes(i.file);
      if (!files.has(f)) continue;
      pushUnique(entry(f).reasons, { code: 'drift', weight: RISK_WEIGHTS.drift, text: `Contract drift: ${i.message}`, task: t.id });
    }
    for (const g of t.guardEvents) {
      for (const p of g.paths ?? []) {
        if (!files.has(p)) continue;
        const verb = g.mode === 'block' ? 'blocked' : 'warned about';
        pushUnique(entry(p).reasons, { code: 'guard', weight: RISK_WEIGHTS.guard, text: `A hook ${verb} a write here (${g.rule})`, task: t.id });
      }
    }
    for (const fd of t.findings) {
      if (!fd.path) continue;
      const f = normalizeSlashes(fd.path);
      if (!files.has(f)) continue;
      pushUnique(entry(f).reasons, { code: 'finding', weight: findingWeight(fd.severity), text: `Verifier finding ${fd.id}: ${fd.severity} ${fd.kind}`, task: t.id });
    }
  }

  const out: RiskFile[] = [];
  for (const [file, e] of files) {
    for (const r of pathReasons(file, root)) pushUnique(e.reasons, r);
    const lines = stats.get(file);
    if (lines) {
      const n = lines.added + lines.removed;
      const kind = fileKind(file);
      if (kind !== 'lock' && n >= MEDIUM_CHANGE) {
        e.reasons.push({ code: 'size', weight: n >= LARGE_CHANGE ? 2 : RISK_WEIGHTS.size, text: `Large change (${n} lines)` });
      }
    }
    if (fileKind(file) === 'code') {
      const testTouched = [...e.tasks].some((id) => {
        const t = pack.tasks.find((x) => x.id === id);
        return t?.scope.changed.some((c) => fileKind(c) === 'test');
      });
      const anyTests = pack.branch ? pack.branch.changed.some((c) => fileKind(c) === 'test') : testTouched;
      if (!anyTests && (pack.branch || e.tasks.size)) {
        e.reasons.push({ code: 'no_test', weight: RISK_WEIGHTS.no_test, text: 'No test file changed with it' });
      }
    }
    const reasons = e.reasons.sort((a, b) => b.weight - a.weight);
    const score = reasons.reduce((n, r) => n + r.weight, 0);
    out.push({
      path: file, score, level: levelOf(score), tasks: [...e.tasks].sort(),
      ...(lines ? { added: lines.added, removed: lines.removed } : {}),
      reasons,
    });
  }
  const size = (f: RiskFile) => (f.added ?? 0) + (f.removed ?? 0);
  return out.sort((a, b) => b.score - a.score || size(b) - size(a) || a.path.localeCompare(b.path));
}

export function summarizeRisk(files: RiskFile[]): RiskSummary {
  const s: RiskSummary = { high: 0, medium: 0, low: 0 };
  for (const f of files) s[f.level]++;
  return s;
}

export interface RiskTextOptions {
  /** Also list low-risk files. */
  all?: boolean;
  /** Most files to list. */
  limit?: number;
}

/** Plain-text ranking for the terminal and MCP: flagged files with their reasons, riskiest first. */
export function renderRiskText(files: RiskFile[], opts: RiskTextOptions = {}): string {
  const s = summarizeRisk(files);
  const head = `Risk ranking: ${s.high} high, ${s.medium} medium, ${s.low} low (${files.length} file${files.length === 1 ? '' : 's'})`;
  if (!files.length) return `${head}\nNo changed files to rank.`;
  const wanted = opts.all ? files : files.filter((f) => f.level !== 'low');
  if (!wanted.length) return `${head}\nEvery changed file is low risk. Pass --all to list them.`;
  const shown = opts.limit && opts.limit > 0 ? wanted.slice(0, opts.limit) : wanted;
  const out = [head, ''];
  for (const f of shown) {
    const lines = f.added !== undefined ? `  +${f.added} -${f.removed}` : '';
    const tasks = f.tasks.length ? `  [${f.tasks.join(', ')}]` : '';
    out.push(`${f.level.toUpperCase().padEnd(6)} ${String(f.score).padStart(2)}  ${f.path}${lines}${tasks}`);
    for (const r of f.reasons) out.push(`           - ${r.text} (+${r.weight})`);
  }
  const hidden = wanted.length - shown.length;
  if (hidden > 0) out.push('', `${hidden} more not shown; raise --limit to see them.`);
  if (!opts.all && s.low) out.push('', `${s.low} low-risk file${s.low === 1 ? '' : 's'} hidden; pass --all to list them.`);
  return out.join('\n');
}

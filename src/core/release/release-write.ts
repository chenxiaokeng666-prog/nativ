// Release prepare and publish: the branch, version files and changelog; then the tag and push.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { planRelease } from './release-plan.js';

export type PrepareResult =
  | { ok: true; version: string; branch: string; files: string[] }
  | { ok: false; error: string };

export type PublishResult =
  | { ok: true; version: string; tag: string }
  | { ok: false; error: string };

// Files that carry the version, relative to the root; only those that exist are touched.
const VERSION_FILES = [
  'package.json', 'VERSION', '.claude-plugin/plugin.json', 'plugin/.claude-plugin/plugin.json',
];

function git(root: string, args: string[]) {
  const res = spawnSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true });
  if (res.error) throw new Error(`git failed: ${res.error.message}`);
  return { status: res.status, out: (res.stdout ?? '').trim(), err: (res.stderr ?? '').trim() };
}

function gitOrThrow(root: string, args: string[]): string {
  const res = git(root, args);
  if (res.status !== 0) throw new Error(`git ${args[0]} failed: ${res.err || res.out}`);
  return res.out;
}

const VERSION_FIELD = /("version"\s*:\s*")[^"]*(")/;

function readVersion(file: string): string {
  const text = fs.readFileSync(file, 'utf8');
  if (path.basename(file) === 'VERSION') return text.trim();
  const version = JSON.parse(text).version;
  if (typeof version !== 'string') throw new Error(`No "version" field in ${file}`);
  return version;
}

function writeVersion(file: string, version: string): void {
  if (path.basename(file) === 'VERSION') {
    fs.writeFileSync(file, `${version}\n`);
    return;
  }
  const text = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, text.replace(VERSION_FIELD, `$1${version}$2`));
}

function existingVersionFiles(root: string): string[] {
  return VERSION_FILES.filter((rel) => fs.existsSync(path.join(root, rel)));
}

function disagreement(root: string, rels: string[]): string | null {
  const versions = rels.map((rel) => ({ rel, v: readVersion(path.join(root, rel)) }));
  if (new Set(versions.map((x) => x.v)).size <= 1) return null;
  const list = versions.map((x) => `${x.rel}=${x.v}`).join(', ');
  return `The version files disagree (${list}). Make them equal before preparing a release.`;
}

function prependChangelog(root: string, version: string, markdown: string): void {
  const file = path.join(root, 'CHANGELOG.md');
  const date = new Date().toISOString().slice(0, 10);
  const section = `## ${version} - ${date}\n\n${markdown}\n`;
  const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const header = /^# [^\n]*\n+/.exec(old)?.[0] ?? '';
  const rest = old.slice(header.length);
  const head = header || '# Changelog\n\n';
  fs.writeFileSync(file, `${head}${section}${rest ? `\n${rest}` : ''}`);
}

function writeRelease(root: string, version: string, markdown: string, rels: string[]): string[] {
  for (const rel of rels) writeVersion(path.join(root, rel), version);
  prependChangelog(root, version, markdown);
  return [...rels, 'CHANGELOG.md'];
}

function buildPrepare(root: string): PrepareResult {
  if (gitOrThrow(root, ['status', '--porcelain'])) {
    return { ok: false, error: 'The working tree has uncommitted changes. Commit or stash them first.' };
  }
  const plan = planRelease(root);
  if (!plan.ok) return { ok: false, error: plan.error };
  if (!plan.next) return { ok: false, error: 'No release needed: only internal changes (bump is none).' };
  const rels = existingVersionFiles(root);
  const mismatch = disagreement(root, rels);
  if (mismatch) return { ok: false, error: mismatch };
  const branch = `release/v${plan.next}`;
  gitOrThrow(root, ['checkout', '-b', branch]);
  const files = writeRelease(root, plan.next, plan.markdown, rels);
  gitOrThrow(root, ['add', '--', ...files]);
  gitOrThrow(root, ['commit', '-q', '-m', `Release ${plan.next}`]);
  return { ok: true, version: plan.next, branch, files };
}

export function prepareRelease(root: string): PrepareResult {
  try {
    return buildPrepare(root);
  } catch (err: any) {
    return { ok: false, error: err?.message ?? String(err) };
  }
}

/** Shows the version and changelog, asks, then tags and pushes; a failed push removes the tag. */
export async function publishRelease(
  root: string,
  show: (version: string, markdown: string) => void,
  ask: () => Promise<boolean>,
): Promise<PublishResult> {
  try {
    const plan = planRelease(root);
    if (!plan.ok) return { ok: false, error: plan.error };
    if (!plan.next) return { ok: false, error: 'No release needed: only internal changes.' };
    show(plan.next, plan.markdown);
    if (!(await ask())) return { ok: false, error: 'Not confirmed; nothing was tagged.' };
    const tag = `v${plan.next}`;
    gitOrThrow(root, ['tag', tag]);
    const push = git(root, ['push', 'origin', tag]);
    if (push.status === 0) return { ok: true, version: plan.next, tag };
    git(root, ['tag', '-d', tag]);
    return { ok: false, error: `The push failed and the local tag was removed: ${push.err}` };
  } catch (err: any) {
    return { ok: false, error: err?.message ?? String(err) };
  }
}

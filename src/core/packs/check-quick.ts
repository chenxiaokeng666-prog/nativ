import { spawnSync } from 'node:child_process';
import type { CheckPack } from './pack-schema.js';
import { detectPackageManager, detectPacks, matchesDetect } from './pack-detect.js';

export interface QuickResult {
  pack: string;
  check: string;
  command: string;
  pass: boolean;
}

/** Quotes one path for a POSIX-style shell. */
export function shellQuote(file: string): string {
  return `'${file.replaceAll("'", "'\\''")}'`;
}

/** Changed and untracked files from git; empty outside a repo. */
export function gitChangedFiles(root: string): string[] {
  const run = (args: string[]) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  const diff = run(['diff', '--name-only', 'HEAD']);
  const fresh = run(['ls-files', '--others', '--exclude-standard']);
  const lines = `${diff.stdout ?? ''}\n${fresh.stdout ?? ''}`.split('\n');
  return [...new Set(lines.map((l) => l.trim()).filter(Boolean))];
}

/** Per-file checks of matching packs with {files} filled in; no proof is written. */
export function runQuickChecks(
  root: string,
  packs: CheckPack[],
  files: string[] = gitChangedFiles(root),
): QuickResult[] {
  if (files.length === 0) return [];
  const pm = detectPackageManager(root);
  const quoted = files.map(shellQuote).join(' ');
  const out: QuickResult[] = [];
  for (const pack of detectPacks(root, packs)) {
    for (const check of pack.checks) {
      if (!check.perFile) continue;
      if (check.requires && !matchesDetect(root, check.requires)) continue;
      const command = check.command.replaceAll('{pm}', pm).replaceAll('{files}', quoted);
      const run = spawnSync(command, { cwd: root, shell: true, stdio: 'inherit' });
      out.push({ pack: pack.id, check: check.id, command, pass: run.status === 0 });
    }
  }
  return out;
}

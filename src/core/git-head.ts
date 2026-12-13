import { spawnSync } from 'node:child_process';

/** Current commit of the checkout at `targetDir`, or null outside git / before the first commit. */
export function resolveGitHead(targetDir: string): string | null {
  const res = spawnSync('git', ['rev-parse', '--verify', 'HEAD'], {
    cwd: targetDir,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (res.status !== 0) return null;
  return (res.stdout ?? '').trim() || null;
}

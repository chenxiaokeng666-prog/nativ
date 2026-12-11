// Shared helper: a temp git repo registered as an external project in a temp nativ home.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ensureProjectId, registerProject } from '../../src/modules/state/index.ts';

export function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, stdio: 'pipe', encoding: 'utf8' });
}

/** Makes tmp/repo with one commit; registers it in the given home (default tmp/home). */
export function makeExternalProject({ home, register = true } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ext-project-'));
  const nativHome = home ?? path.join(tmp, 'home');
  fs.mkdirSync(nativHome, { recursive: true });
  const repo = path.join(tmp, 'repo');
  fs.mkdirSync(repo);
  git(repo, 'init', '-q');
  git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '--allow-empty', '-qm', 'first');
  const id = ensureProjectId(repo);
  if (register) registerProject(nativHome, id, repo);
  const cleanup = () => fs.rmSync(tmp, { recursive: true, force: true });
  return { tmp, home: nativHome, repo, id, cleanup };
}

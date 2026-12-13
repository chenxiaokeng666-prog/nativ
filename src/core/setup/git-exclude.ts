import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { applyBlock, removeBlock } from './gitignore-block.js';

/** The shared git dir; a linked worktree has its own .git file but shares this one. */
export function gitCommonDir(root: string): string {
  const out = spawnSync('git', ['rev-parse', '--git-common-dir'], { cwd: root, encoding: 'utf8' });
  if (out.status !== 0) throw new Error(`${root} is not inside a git work tree`);
  return path.resolve(root, out.stdout.trim());
}

export function excludeFilePath(root: string): string {
  return path.join(gitCommonDir(root), 'info', 'exclude');
}

function readExisting(file: string): string | null {
  if (!fs.existsSync(file)) return null;
  return fs.readFileSync(file, 'utf8');
}

/** Writes nativ's block into the common exclude file. Returns true when the file changed. */
export function writeExcludeBlock(root: string, paths: string[]): boolean {
  const file = excludeFilePath(root);
  const existing = readExisting(file);
  const next = applyBlock(existing, paths);
  if (next === existing) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, next, 'utf8');
  return true;
}

/** Removes only nativ's block. Returns true when the file changed. */
export function removeExcludeBlock(root: string): boolean {
  const file = excludeFilePath(root);
  const existing = readExisting(file);
  if (existing === null) return false;
  const next = removeBlock(existing);
  if (next === existing) return false;
  fs.writeFileSync(file, next, 'utf8');
  return true;
}

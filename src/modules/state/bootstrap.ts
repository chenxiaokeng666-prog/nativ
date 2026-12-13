import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ensureProjectId, readProjectId, replaceProjectId } from './project-id.js';
import { checkProject, copyRefusal, registerProject } from './project-registry.js';
import { resolveStateHome } from './state-home.js';
import { LEGACY_DIRS } from './state-names.js';

export interface BootstrapOptions {
  root: string;
  home?: string;
  newId?: boolean;
  adopt?: boolean;
  confirm?: string;
}

export interface BootstrapResult {
  status: 'new' | 'same' | 'moved' | 'copy' | 'in-tree';
  id: string | null;
}

function requireGitRepo(root: string): void {
  try {
    execFileSync('git', ['rev-parse', '--git-dir'], { cwd: root, stdio: 'ignore' });
  } catch {
    throw new Error(`${root} is not a git repository; run \`git init\` first.`);
  }
}

function createFolders(home: string, id: string): void {
  fs.mkdirSync(path.join(home, 'projects', id, 'local'), { recursive: true });
}

function finish(home: string, root: string, id: string, status: BootstrapResult['status']) {
  registerProject(home, id, root);
  createFolders(home, id);
  return { status, id };
}

/** Creates the id, registry entry and state folders for a repo; handles moved and copied folders. */
export function bootstrapState(opts: BootstrapOptions): BootstrapResult {
  const root = opts.root;
  const home = opts.home ?? resolveStateHome();
  if (fs.existsSync(path.join(root, LEGACY_DIRS.state))) return { status: 'in-tree', id: null };
  requireGitRepo(root);
  if (opts.newId) {
    return finish(home, root, replaceProjectId(root), 'new');
  }
  const hadId = readProjectId(root) !== null;
  const id = ensureProjectId(root);
  const check = checkProject(home, id, root);
  if (check.status === 'copy' && !opts.adopt) throw new Error(copyRefusal(check.oldRoot));
  if (check.status === 'copy') {
    throw new Error(`The old folder ${check.oldRoot} still exists; --adopt needs it gone.`);
  }
  if (opts.adopt) {
    if (!opts.confirm) throw new Error('--adopt needs --confirm <id> with the typed project id.');
    if (opts.confirm !== id) throw new Error('The confirm value does not match the project id.');
  }
  const status = check.status === 'new' && hadId ? 'new' : check.status;
  return finish(home, root, id, status);
}

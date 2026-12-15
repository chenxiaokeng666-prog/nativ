import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ensureProjectId, replaceProjectId } from './project-id.js';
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
  /** Entry names moved from a stray <root>/.nativ/ into the external local/ folder. */
  moved?: string[];
  /** Entry names left in <root>/.nativ/: the name is taken in local/, or the rename failed. */
  kept?: string[];
}

function requireGitRepo(root: string): void {
  try {
    execFileSync('git', ['rev-parse', '--git-dir'], { cwd: root, stdio: 'ignore' });
  } catch {
    throw new Error(`${root} is not a git repository; run \`git init\` first.`);
  }
}

function createFolders(home: string, id: string): string {
  const local = path.join(home, 'projects', id, 'local');
  fs.mkdirSync(local, { recursive: true });
  return local;
}

// Renames only onto a free name. A taken name or a failed rename (e.g. across drives) returns
// false, and the caller reports the entry as kept.
function moveEntry(from: string, to: string): boolean {
  if (fs.existsSync(to)) return false;
  try {
    fs.renameSync(from, to);
  } catch {
    return false;
  }
  return true;
}

// Moves a stray .nativ/ by entry name only: *.local.json may hold credentials, so nothing is read.
function adoptStraySettings(root: string, local: string): Pick<BootstrapResult, 'moved' | 'kept'> {
  const stray = path.join(root, LEGACY_DIRS.settings);
  if (!fs.existsSync(stray) || !fs.lstatSync(stray).isDirectory()) return {};
  const moved: string[] = [];
  const kept: string[] = [];
  for (const name of fs.readdirSync(stray)) {
    if (moveEntry(path.join(stray, name), path.join(local, name))) moved.push(name);
    else kept.push(name);
  }
  if (fs.readdirSync(stray).length === 0) fs.rmdirSync(stray);
  return { moved, kept };
}

function finish(home: string, root: string, id: string, status: BootstrapResult['status']) {
  registerProject(home, id, root);
  const local = createFolders(home, id);
  return { status, id, ...adoptStraySettings(root, local) };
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
  return finish(home, root, id, check.status);
}

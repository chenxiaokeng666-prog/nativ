// Migration steps 1-3: list what moves, copy it with a SHA-256 manifest, verify the copy.
// Nothing is deleted here; the in-tree folders keep winning until the later remove step.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  resolveState, resolveStateHome, ensureProjectId, readProjectId, registerProject, withFileLockSync,
  writeJsonAtomicSync, LEGACY_DIRS, STATE_NAMES, statePath,
} from '../modules/state/index.js';
import type { StateLocation } from '../modules/state/index.js';
import { isAppendOnly, isPrefix } from './migrate-logs.js';
import { activeSessionWarnings } from './migrate-sessions.js';
import { planStore } from '../modules/plan/index.js';

export type MigrateSide = 'state' | 'local';

export interface MigrateFile {
  side: MigrateSide;
  path: string; // relative to its side, forward slashes
  size: number;
  mtimeMs?: number;
}

export interface MigrateListing {
  projectRoot: string;
  projectId: string | null;
  targetDir: string;
  files: MigrateFile[];
  totalBytes: number;
  blockers: string[];
  warnings?: string[];
}

export interface ManifestFile extends MigrateFile {
  sha256: string;
}

export interface MigrationManifest {
  projectId: string;
  createdAt: string;
  verified: boolean;
  files: ManifestFile[];
}

export interface VerifyReport {
  ok: boolean;
  checked: number;
  problems: string[];
}

const SKIPPED = /\.(lock|tmp)$/;

function targetFor(home: string, id: string | null): string {
  return path.join(home, 'projects', id ?? '<assigned-on-copy>');
}

function sourceDir(root: string, side: MigrateSide): string {
  return path.join(root, side === 'state' ? LEGACY_DIRS.state : LEGACY_DIRS.settings);
}

function copyDir(target: string, side: MigrateSide): string {
  return side === 'state' ? target : path.join(target, 'local');
}

function manifestFile(target: string): string {
  // The copy target is a plain folder; both roots point at it.
  return statePath({ stateDir: target, settingsDir: target } as StateLocation, 'migration');
}

// Regular files only: links and junctions are never followed.
function walk(base: string, rel = ''): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(path.join(base, rel), { withFileTypes: true })) {
    if (entry.isSymbolicLink() || SKIPPED.test(entry.name)) continue;
    const next = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...walk(base, next));
    else if (entry.isFile()) out.push(next);
  }
  return out;
}

function listSide(root: string, side: MigrateSide): MigrateFile[] {
  const base = sourceDir(root, side);
  if (!fs.existsSync(base)) return [];
  return walk(base).map((p) => ({ side, path: p, size: stat(base, p).size, mtimeMs: stat(base, p).mtimeMs }));
}

function stat(base: string, p: string): fs.Stats {
  return fs.statSync(path.join(base, p));
}

function hashBytes(bytes: Buffer): string {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function hashFile(file: string): string {
  return hashBytes(fs.readFileSync(file));
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

interface QueueRecord {
  pid: number;
  host?: string;
}

// A live queue process; a Studio host means the Studio is running it.
function runningQueue(root: string): QueueRecord | null {
  const file = path.join(sourceDir(root, 'local'), STATE_NAMES.queue.rel);
  if (!fs.existsSync(file)) return null;
  const record = JSON.parse(fs.readFileSync(file, 'utf8')) as QueueRecord;
  return pidAlive(record.pid) ? record : null;
}

/** What makes copying or removing unsafe right now; empty when nothing is running. */
export function findBlockers(loc: StateLocation): string[] {
  const blockers: string[] = [];
  const plan = planStore.readPlan(loc.projectRoot);
  const busy = (plan?.milestones ?? []).flatMap((m) => m.tasks).filter((t) => t.status === 'in_progress');
  if (busy.length) blockers.push(`Task in progress: ${busy.map((t) => t.id).join(', ')}`);
  if (fs.existsSync(loc.worktreesDir) && fs.readdirSync(loc.worktreesDir).length) {
    blockers.push(`Active worktrees in ${loc.worktreesDir}`);
  }
  const queue = runningQueue(loc.projectRoot);
  if (queue) blockers.push('The queue is running');
  if (queue?.host === 'studio') blockers.push('The Studio is running');
  return blockers;
}

/** Why a folder cannot be migrated, or null when it holds legacy in-tree state. */
export function migrateRefusal(loc: StateLocation): string | null {
  if (loc.mode === 'external') {
    return 'This project already keeps its state outside; nothing to migrate.';
  }
  if (loc.mode !== 'unmanaged') return null;
  const stray = fs.existsSync(path.join(loc.projectRoot, LEGACY_DIRS.settings));
  if (stray) {
    return (
      'This folder has only a stray .nativ/ and no .ai/, so there is nothing to migrate. ' +
      'Run nativ init or nativ setup; they move it out.'
    );
  }
  return 'This folder keeps no nativ state inside it; nothing to migrate. Run nativ init.';
}

function requireLegacy(startDir?: string, home?: string): StateLocation {
  const loc = resolveState(startDir, { home });
  const refusal = migrateRefusal(loc);
  if (refusal) throw new Error(refusal);
  return loc;
}

/** Step 1: lists every file, the target and the blockers. Changes nothing. */
export function migrateDryRun(startDir?: string, home = resolveStateHome()): MigrateListing {
  const loc = requireLegacy(startDir, home);
  const files = [...listSide(loc.projectRoot, 'state'), ...listSide(loc.projectRoot, 'local')];
  const projectId = readProjectId(loc.projectRoot);
  return {
    projectRoot: loc.projectRoot,
    projectId,
    targetDir: targetFor(home, projectId),
    files,
    totalBytes: files.reduce((sum, f) => sum + f.size, 0),
    blockers: findBlockers(loc),
    warnings: activeSessionWarnings(
      files.map((f) => ({ path: f.path, mtimeMs: f.mtimeMs ?? 0 })),
      runningQueue(loc.projectRoot),
    ),
  };
}

function copyAll(listing: MigrateListing, target: string): ManifestFile[] {
  return listing.files.map((f) => {
    const from = path.join(sourceDir(listing.projectRoot, f.side), f.path);
    const to = path.join(copyDir(target, f.side), f.path);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    const bytes = fs.readFileSync(from);
    fs.writeFileSync(to, bytes);
    return { ...f, size: bytes.length, sha256: hashBytes(bytes) };
  });
}

/** Step 2: assigns the id, copies under the plan lock and writes the manifest (verified false). */
export function migrateCopy(startDir?: string, home = resolveStateHome()): MigrationManifest {
  const listing = migrateDryRun(startDir, home);
  if (listing.blockers.length) throw new Error(`Migration blocked: ${listing.blockers.join('; ')}`);
  const projectId = ensureProjectId(listing.projectRoot);
  registerProject(home, projectId, listing.projectRoot);
  const target = targetFor(home, projectId);
  const planFile = path.join(sourceDir(listing.projectRoot, 'state'), STATE_NAMES.plan.rel);
  const files = withFileLockSync(planFile, () => copyAll(listing, target));
  const manifest: MigrationManifest = { projectId, createdAt: new Date().toISOString(), verified: false, files };
  writeJsonAtomicSync(manifestFile(target), manifest);
  return manifest;
}

// A log may have grown: its copy must be a prefix of it; the tail is appended.
function checkLog(from: string, to: string, f: ManifestFile): string | null {
  const live = fs.readFileSync(from);
  const copy = fs.readFileSync(to);
  if (!isPrefix(copy, live)) return `${f.side}/${f.path}: copy is not a prefix of the log`;
  if (hashBytes(copy) !== f.sha256) return `${f.side}/${f.path}: copy differs`;
  if (live.length > copy.length) fs.appendFileSync(to, live.subarray(copy.length));
  f.size = live.length;
  f.sha256 = hashBytes(live);
  return null;
}

function checkFile(root: string, target: string, f: ManifestFile): string | null {
  const from = path.join(sourceDir(root, f.side), f.path);
  const to = path.join(copyDir(target, f.side), f.path);
  if (!fs.existsSync(from)) return `${f.side}/${f.path}: missing in the project`;
  if (!fs.existsSync(to)) return `${f.side}/${f.path}: missing in the copy`;
  if (isAppendOnly(f.path)) return checkLog(from, to, f);
  const original = hashFile(from);
  if (original !== f.sha256) return `${f.side}/${f.path}: changed since the copy`;
  return hashFile(to) === original ? null : `${f.side}/${f.path}: copy differs`;
}

export function readMigrationManifest(target: string): MigrationManifest {
  return JSON.parse(fs.readFileSync(manifestFile(target), 'utf8')) as MigrationManifest;
}

/** Step 3: re-hashes both sides; verified becomes true only on an exact match. Repeatable. */
export function migrateVerify(startDir?: string, home = resolveStateHome()): VerifyReport {
  const loc = requireLegacy(startDir, home);
  const projectId = readProjectId(loc.projectRoot);
  const target = targetFor(home, projectId);
  const file = manifestFile(target);
  if (!projectId || !fs.existsSync(file)) throw new Error('No migration copy found; run --copy first.');
  const manifest = readMigrationManifest(target);
  const problems = manifest.files.map((f) => checkFile(loc.projectRoot, target, f)).filter((p): p is string => !!p);
  const known = new Set(manifest.files.map((f) => `${f.side}/${f.path}`));
  const extra = [...listSide(loc.projectRoot, 'state'), ...listSide(loc.projectRoot, 'local')]
    .filter((f) => !known.has(`${f.side}/${f.path}`));
  problems.push(...extra.map((f) => `${f.side}/${f.path}: not in the copy`));
  const ok = problems.length === 0;
  writeJsonAtomicSync(file, { ...manifest, verified: ok });
  return { ok, checked: manifest.files.length, problems };
}

export interface AutoStep {
  name: 'dry-run' | 'copy' | 'verify';
  ok: boolean;
  detail: string;
}

export interface AutoResult {
  steps: AutoStep[];
  stoppedAt: AutoStep['name'] | null;
  removeOldCommand: string | null;
  warnings: string[];
}

/** Runs dry-run, copy, verify in order, stops at the first failure and never removes. */
export function migrateAuto(startDir?: string, home = resolveStateHome()): AutoResult {
  const steps: AutoStep[] = [];
  let warnings: string[] = [];
  const stop = (name: AutoStep['name'], detail: string): AutoResult => {
    steps.push({ name, ok: false, detail });
    return { steps, stoppedAt: name, removeOldCommand: null, warnings };
  };
  const listing = migrateDryRun(startDir, home);
  warnings = listing.warnings ?? [];
  if (listing.blockers.length) return stop('dry-run', listing.blockers.join('; '));
  steps.push({ name: 'dry-run', ok: true, detail: `${listing.files.length} files` });
  try {
    const manifest = migrateCopy(startDir, home);
    steps.push({ name: 'copy', ok: true, detail: `${manifest.files.length} files copied` });
  } catch (err) {
    return stop('copy', (err as Error).message);
  }
  const report = migrateVerify(startDir, home);
  if (!report.ok) return stop('verify', report.problems.join('; '));
  steps.push({ name: 'verify', ok: true, detail: `${report.checked} files match` });
  return { steps, stoppedAt: null, removeOldCommand: 'nativ migrate --remove-old', warnings };
}

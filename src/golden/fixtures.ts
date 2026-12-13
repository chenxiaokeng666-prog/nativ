import fs from 'node:fs';
import path from 'node:path';
import {
  FIXTURE_COMPLEXITIES, FIXTURE_ROLES,
  type Fixture, type FixtureKind, type FixtureRole, type FixtureTask,
} from './types.js';

const KINDS: FixtureKind[] = ['task', 'research'];
const PARTS = ['repo', 'hidden', 'solution'];

function refuse(dir: string, why: string): never {
  throw new Error(`Fixture ${path.basename(dir)} is invalid: ${why}.`);
}

function isText(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== '';
}

function isTextList(v: unknown): v is string[] {
  return Array.isArray(v) && v.length > 0 && v.every(isText);
}

function readJson(dir: string): Record<string, unknown> {
  const file = path.join(dir, 'fixture.json');
  if (!fs.existsSync(file)) refuse(dir, 'fixture.json is missing');
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch {
    refuse(dir, 'fixture.json is not valid JSON');
  }
  return refuse(dir, 'fixture.json must hold an object');
}

function checkParts(dir: string): void {
  for (const part of PARTS) {
    const p = path.join(dir, part);
    if (!fs.existsSync(p) || !fs.statSync(p).isDirectory()) {
      refuse(dir, `the ${part}/ folder is missing`);
    }
  }
}

function checkTask(dir: string, t: unknown): FixtureTask {
  if (!t || typeof t !== 'object') refuse(dir, 'task must be an object');
  const task = t as Record<string, unknown>;
  for (const key of ['title', 'description', 'assignedSubagent', 'verificationCommand']) {
    if (!isText(task[key])) refuse(dir, `task.${key} must be a non-empty string`);
  }
  if (!isTextList(task.targetFiles)) refuse(dir, 'task.targetFiles must list at least one file');
  if (!isTextList(task.acceptanceCriteria)) {
    refuse(dir, 'task.acceptanceCriteria must list at least one item');
  }
  if (!(FIXTURE_COMPLEXITIES as readonly unknown[]).includes(task.complexity)) {
    refuse(dir, `task.complexity must be one of ${FIXTURE_COMPLEXITIES.join(', ')}`);
  }
  return task as unknown as FixtureTask;
}

// Loads golden/<id>; throws one sentence naming the first problem.
export function loadFixture(dir: string): Fixture {
  const abs = path.resolve(dir);
  if (!fs.existsSync(abs)) refuse(abs, 'the folder does not exist');
  const raw = readJson(abs);
  if (!isText(raw.id)) refuse(abs, 'id must be a non-empty string');
  if (raw.id !== path.basename(abs)) refuse(abs, `id "${raw.id}" must match the folder name`);
  if (!isText(raw.title)) refuse(abs, 'title must be a non-empty string');
  if (!(FIXTURE_ROLES as readonly unknown[]).includes(raw.role)) {
    refuse(abs, `role must be one of ${FIXTURE_ROLES.join(', ')}`);
  }
  if (!(KINDS as unknown[]).includes(raw.kind)) refuse(abs, 'kind must be "task" or "research"');
  const trials = raw.trials;
  if (typeof trials !== 'number' || !Number.isInteger(trials) || trials < 1) {
    refuse(abs, 'trials must be a whole number of at least 1');
  }
  if (!isTextList(raw.hidden)) refuse(abs, 'hidden must list at least one command');
  const task = checkTask(abs, raw.task);
  checkParts(abs);
  return {
    id: raw.id, title: raw.title, role: raw.role as FixtureRole, kind: raw.kind as FixtureKind,
    trials, task, hidden: raw.hidden,
    dir: abs, repoDir: path.join(abs, 'repo'),
    hiddenDir: path.join(abs, 'hidden'), solutionDir: path.join(abs, 'solution'),
  };
}

// Loads every fixture folder under goldenDir, sorted by id.
export function loadFixtures(goldenDir: string): Fixture[] {
  if (!fs.existsSync(goldenDir)) return [];
  return fs.readdirSync(goldenDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => loadFixture(path.join(goldenDir, e.name)))
    .sort((a, b) => a.id.localeCompare(b.id));
}

import fs from 'node:fs';
import path from 'node:path';
import type { CheckPack } from './pack-schema.js';

type Detect = CheckPack['detect'];

export interface SuggestedCheck {
  pack: string;
  check: string;
  kind: string;
  command: string;
  timeoutSeconds?: number;
}

const LOCKFILES: Array<[string, string]> = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lockb', 'bun'],
  ['package-lock.json', 'npm'],
];

function readJson(file: string): Record<string, any> | null {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`Invalid JSON in ${file}: ${(err as Error).message}`);
  }
}

function pyprojectDeps(root: string): string[] {
  const file = path.join(root, 'pyproject.toml');
  if (!fs.existsSync(file)) return [];
  const text = fs.readFileSync(file, 'utf8').toLowerCase();
  return text.match(/[a-z0-9_.-]+(?=\s*(?:[=<>~!\[;"']|$))/g) ?? [];
}

/** Package manager from the lockfile; npm when none is found. */
export function detectPackageManager(root: string): string {
  const hit = LOCKFILES.find(([file]) => fs.existsSync(path.join(root, file)));
  return hit ? hit[1] : 'npm'; // nativ-allow-fallback
}

/** True when every rule present in the detect block matches the project folder. */
export function matchesDetect(root: string, detect: Detect): boolean {
  const exists = (f: string) => fs.existsSync(path.join(root, f));
  if (detect.allFiles && !detect.allFiles.every(exists)) return false;
  if (detect.anyFiles && !detect.anyFiles.some(exists)) return false;
  if (detect.packageJson && !matchesPackageJson(root, detect.packageJson)) return false;
  if (detect.pyproject) {
    const deps = pyprojectDeps(root);
    const wanted = detect.pyproject.anyDependency;
    if (!wanted || !wanted.some((d) => deps.includes(d.toLowerCase()))) return false;
  }
  return true;
}

function matchesPackageJson(root: string, rule: NonNullable<Detect['packageJson']>): boolean {
  const pkg = readJson(path.join(root, 'package.json'));
  if (!pkg) return false;
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
  const scripts = Object.keys(pkg.scripts ?? {});
  if (rule.anyDependency && !rule.anyDependency.some((d) => deps.includes(d))) return false;
  if (rule.scripts && !rule.scripts.every((s) => scripts.includes(s))) return false;
  return true;
}

export function detectPacks(root: string, packs: CheckPack[]): CheckPack[] {
  return packs.filter((pack) => matchesDetect(root, pack.detect));
}

const TEST_FILE = /(^|[\\/.-])(test|tests|spec)[\\/.-]|\.(test|spec)\.[a-z]+$|_test\.[a-z]+$/i;

/** First file in the list that looks like a test file, or null. */
export function pickTestFile(files: string[]): string | null {
  return files.find((f) => TEST_FILE.test(f)) ?? null;
}

/** Detected packs' checks with placeholders filled; checks lacking a test file are skipped. */
export function suggestChecks(
  root: string,
  packs: CheckPack[],
  files: string[] = [],
): SuggestedCheck[] {
  const pm = detectPackageManager(root);
  const testFile = pickTestFile(files);
  const out: SuggestedCheck[] = [];
  for (const pack of detectPacks(root, packs)) {
    for (const check of pack.checks) {
      if (check.perFile) continue;
      if (check.requires && !matchesDetect(root, check.requires)) continue;
      if (check.command.includes('{testFile}') && !testFile) continue;
      const command = check.command.replaceAll('{pm}', pm).replaceAll('{testFile}', testFile ?? '');
      out.push({ pack: pack.id, check: check.id, kind: check.kind, command, timeoutSeconds: check.timeoutSeconds });
    }
  }
  return out;
}

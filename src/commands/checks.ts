import path from 'node:path';
import {
  gitChangedFiles,
  loadShippedPacks,
  runQuickChecks,
  suggestChecks,
  tryCheck,
} from '../modules/gate/index.js';
export interface ChecksSuggestOptions {
  files?: string;
  json?: boolean;
}

/** Prints the checks the shipped packs suggest for this project. */
export function runChecksSuggest(targetDirArg?: string, options: ChecksSuggestOptions = {}) {
  const root = path.resolve(targetDirArg ?? process.cwd());
  const files = options.files ? options.files.split(',').map((f) => f.trim()) : [];
  const suggestions = suggestChecks(root, loadShippedPacks(), files);
  if (options.json) {
    console.log(JSON.stringify({ suggestions }, null, 2));
    return suggestions;
  }
  if (suggestions.length === 0) console.log('No check packs match this project.');
  for (const s of suggestions) console.log(`${s.pack}:${s.check} (${s.kind})  ${s.command}`);
  return suggestions;
}

export interface ChecksTryOptions {
  files?: string;
}

/** Runs one suggested check in a clean copy and records the proof. */
export async function runChecksTry(spec: string, targetDirArg?: string, options: ChecksTryOptions = {}) {
  const root = path.resolve(targetDirArg ?? process.cwd());
  const files = options.files ? options.files.split(',').map((f) => f.trim()) : [];
  const { proof, warnings } = await tryCheck(root, loadShippedPacks(), spec, files);
  for (const w of warnings) console.log(w);
  console.log(`${spec}: ${proof.pass ? 'pass' : 'fail'} (${proof.durationMs} ms)`);
  if (!proof.pass) process.exitCode = 1;
  return proof;
}

export interface CheckQuickOptions {
  files?: string;
  json?: boolean;
}

/** Runs per-file pack checks on changed files; no proof, no task completion. */
export function runCheckQuick(
  targetDirArg?: string,
  options: CheckQuickOptions = {},
  packs: ReturnType<typeof loadShippedPacks> =loadShippedPacks(),
) {
  const root = path.resolve(targetDirArg ?? process.cwd());
  const files = options.files ? options.files.split(',').map((f) => f.trim()) : undefined;
  let results: ReturnType<typeof runQuickChecks> = [];
  try {
    results = runQuickChecks(root, packs, files ?? gitChangedFiles(root));
  } catch (err) {
    console.error((err as Error).message);
    process.exitCode = 1;
    return results;
  }
  if (options.json) console.log(JSON.stringify({ results }, null, 2));
  else if (results.length === 0) console.log('No per-file check applies to the changed files.');
  else for (const r of results) console.log(`${r.pack}:${r.check}: ${r.pass ? 'pass' : 'fail'}`);
  if (results.some((r) => !r.pass)) process.exitCode = 1;
  return results;
}

import path from 'node:path';
import { loadShippedPacks, suggestChecks } from '../modules/gate/index.js';
import { tryCheck } from '../core/packs/pack-proof.js';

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

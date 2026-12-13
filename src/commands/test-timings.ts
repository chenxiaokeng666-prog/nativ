import pc from 'picocolors';
import { resolveState } from '../modules/state/index.js';
import { readTestTimings, slowestSuites } from '../modules/gate/index.js';

export interface TestTimingsOptions {
  json?: boolean;
  top?: string;
}

const DEFAULT_TOP = 15;

function parseTop(raw?: string): number {
  if (raw === undefined) return DEFAULT_TOP;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--top must be a positive whole number, got "${raw}"`);
  return n;
}

export function runTestTimings(targetDirArg?: string, options: TestTimingsOptions = {}): void {
  const top = parseTop(options.top);
  const file = readTestTimings(resolveState(targetDirArg));
  if (!file) {
    console.log('No full test run has been recorded yet.');
    return;
  }
  const suites = slowestSuites(file, top);
  if (options.json) {
    console.log(JSON.stringify({ ...file, suites }, null, 2));
    return;
  }
  console.log(pc.bold(`Last full run: ${file.at} on commit ${file.commit}`));
  console.log(`Mode ${file.mode}, ${file.jobs} job(s), total ${file.totalMs} ms, `
    + `start-up about ${file.startupMs} ms`);
  if (file.serialTotalMs !== undefined) {
    console.log(`Last serial run: total ${file.serialTotalMs} ms`);
  }
  console.log(`Slowest ${suites.length} suites:`);
  for (const s of suites) console.log(`  ${String(s.ms).padStart(7)} ms  ${s.name}${s.code ? ' (failed)' : ''}`);
}

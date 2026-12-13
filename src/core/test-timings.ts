import fs from 'node:fs';
import { statePath, type StateLocation } from '../modules/state/index.js';

export interface SuiteTiming {
  name: string;
  ms: number;
  code: number;
}

export interface TestTimingsFile {
  v: 1;
  at: string;
  commit: string;
  mode: 'serial' | 'parallel';
  jobs: number;
  totalMs: number;
  startupMs: number;
  suites: SuiteTiming[];
  serialTotalMs?: number;
}

// Returns null when no run has been recorded yet.
export function readTestTimings(loc: StateLocation): TestTimingsFile | null {
  const file = statePath(loc, 'testTimings');
  if (!fs.existsSync(file)) return null;
  let parsed: TestTimingsFile;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as TestTimingsFile;
  } catch (err) {
    throw new Error(`Malformed test timings file ${file}: ${(err as Error).message}`);
  }
  if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.suites)) {
    throw new Error(`Unsupported test timings file ${file}: expected version 1 with suites`);
  }
  return parsed;
}

export function slowestSuites(file: TestTimingsFile, n: number): SuiteTiming[] {
  return [...file.suites].sort((a, b) => b.ms - a.ms).slice(0, n);
}

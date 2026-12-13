import fs from 'node:fs';
import path from 'node:path';
import { runBenchmarks, BenchmarkOptions, BenchmarkReport } from '../core/benchmark.js';
import { resolveState, statePath } from '../modules/state/index.js';

export interface BenchRun {
  report: BenchmarkReport;
  /** Absolute path the report was written to, when one was. */
  savedTo?: string;
}

/** Runs the benchmarks and writes the report to `output`, or to .ai when the project has one. */
export async function runAndSaveBenchmarks(
  targetDir: string,
  options: BenchmarkOptions & { output?: string } = {},
): Promise<BenchRun> {
  const report = await runBenchmarks(options);

  // Write to output file if requested or if inside an existing .ai project
  let outputPath = options.output;
  if (!outputPath) {
    const loc = resolveState(targetDir);
    if (fs.existsSync(loc.stateDir)) {
      outputPath = statePath(loc, 'benchmarkReport');
    }
  }
  if (!outputPath) return { report };

  const resolvedOutput = path.resolve(outputPath);
  const outDir = path.dirname(resolvedOutput);
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }
  fs.writeFileSync(resolvedOutput, JSON.stringify(report, null, 2) + '\n', 'utf8');
  return { report, savedTo: resolvedOutput };
}

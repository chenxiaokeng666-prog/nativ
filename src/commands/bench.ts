import path from 'node:path';
import pc from 'picocolors';
import { formatBenchmarkReport, BenchmarkOptions, BenchmarkReport } from '../core/benchmark.js';
import { runAndSaveBenchmarks } from '../tools/bench.js';
import { resolveRole } from '../modules/settings/index.js';

export interface BenchCommandOptions extends BenchmarkOptions {
  output?: string;
  json?: boolean;
  scenario?: string;
  concurrency?: number;
}

/** Run options with the project root and the worker's configured effort. */
export function benchRunOptions(targetDir: string, options: BenchCommandOptions): BenchCommandOptions {
  const effort = resolveRole(targetDir, 'worker').effort ?? undefined;
  return { ...options, root: targetDir, effort };
}

export async function runBench(targetDirArg?: string, options: BenchCommandOptions = {}) {
  const targetDir = path.resolve(targetDirArg || process.cwd());

  try {
    if (!options.json) {
      console.log(pc.bold(pc.cyan('\n🚀 Initiating Nativ Synthetic Benchmark Matrix...')));
      if (options.scenario) {
        console.log(pc.dim(`  Target Scenario: `) + pc.yellow(options.scenario));
      }
      if (options.concurrency) {
        console.log(pc.dim(`  Simulated Workers: `) + pc.yellow(String(options.concurrency)));
      }
    }

    const { report, savedTo } = await runAndSaveBenchmarks(targetDir, benchRunOptions(targetDir, options));

    if (options.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(formatBenchmarkReport(report));
    }

    if (savedTo && !options.json) {
      console.log(pc.dim(`📁 Benchmark report saved to: `) + pc.white(savedTo) + '\n');
    }

    if (report.summary.failedScenarios > 0) {
      process.exitCode = 1;
    }

    return report;
  } catch (err: any) {
    console.error(pc.red(`\n✖ Benchmark suite failed: ${err.message}`));
    process.exitCode = 1;
  }
}

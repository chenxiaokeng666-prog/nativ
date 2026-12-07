// Contract test generation as data, shared by the CLI and the MCP tool.
import path from 'node:path';
import { generateContractTests, TestGenError } from './test-generator.js';
import type { TestFramework, TestGenResult } from './test-generator-types.js';

export interface TestGenRunOptions {
  output?: string;
  framework?: string;
  baseUrl?: string;
  dryRun?: boolean;
}

export type TestGenOutcome =
  | { ok: true; result: TestGenResult }
  | { ok: false; code: string; message: string };

export function runTestGeneration(targetDirArg: string | undefined, options: TestGenRunOptions): TestGenOutcome {
  const targetDir = path.resolve(targetDirArg || process.cwd());
  try {
    const result = generateContractTests({
      targetDir,
      outputDir: options.output,
      framework: options.framework as TestFramework | undefined,
      baseUrl: options.baseUrl,
      dryRun: options.dryRun,
    });
    return { ok: true, result };
  } catch (err) {
    const code = err instanceof TestGenError ? err.code : 'TEST_GEN_FAILED';
    return { ok: false, code, message: err instanceof Error ? err.message : String(err) };
  }
}

/** JSON text of a run, as the CLI prints it with --json. */
export function testGenJson(outcome: TestGenOutcome): { text: string; failed: boolean } {
  if (outcome.ok) return { text: JSON.stringify(outcome.result, null, 2), failed: false };
  const error = { code: outcome.code, message: outcome.message };
  return { text: JSON.stringify({ error }, null, 2), failed: true };
}

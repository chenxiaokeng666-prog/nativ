import pc from 'picocolors';
import { runTestGeneration, testGenJson, TEST_FRAMEWORKS } from '../modules/contracts/index.js';
import type { TestGenResult } from '../modules/contracts/index.js';

/**
 * `nativ test gen`: synthesizes contract and database integrity tests from .ai/ contracts.
 * Generated suites read live structure through `nativ db inspect --json`, never credentials.
 */

export interface TestGenCommandOptions {
  output?: string;
  framework?: string;
  baseUrl?: string;
  dryRun?: boolean;
  json?: boolean;
}

const SUITE_LABEL: Record<string, string> = {
  'api-contract': 'API contract',
  'db-integrity': 'DB integrity',
  support: 'support',
};

export async function runTestGen(targetDirArg?: string, options: TestGenCommandOptions = {}): Promise<TestGenResult | null> {
  const outcome = runTestGeneration(targetDirArg, options);
  if (!outcome.ok) {
    if (options.json) console.log(testGenJson(outcome).text);
    else console.error(pc.red(`\n✖ ${outcome.message}\n`));
    process.exitCode = 1;
    return null;
  }
  const result = outcome.result;

  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
    return result;
  }

  const mode = options.dryRun ? pc.yellow(' (dry run, nothing written)') : '';
  console.log(pc.bold(pc.cyan(`\nContract Test Generator: ${result.projectName}`)) + mode);
  console.log(pc.dim(`Framework: ${result.framework} · Output: ${result.outputDir}\n`));

  if (!result.files.length) {
    console.log(pc.yellow('No endpoints or tables in .ai/ contracts produced tests.\n'));
    return result;
  }

  for (const file of result.files) {
    const label = SUITE_LABEL[file.suiteType] ?? file.suiteType;
    console.log(`  ${options.dryRun ? pc.dim('○') : pc.green('✔')} ${file.relativePath} ${pc.dim(`[${label}]`)}`);
  }

  console.log(
    `\n${pc.bold(String(result.endpointsCovered))} endpoints and ${pc.bold(String(result.tablesCovered))} tables covered` +
      pc.dim(` in ${result.durationMs}ms`),
  );
  console.log(pc.dim('Set NATIV_TEST_BASE_URL to point the API suites at another server; DB suites skip when the database is unreachable.\n'));
  return result;
}

export const TEST_GEN_FRAMEWORK_HELP = `Test framework (${TEST_FRAMEWORKS.join(', ')})`;

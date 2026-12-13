import path from 'node:path';
import { z } from 'zod';
import { runTestGeneration, testGenJson, TEST_FRAMEWORKS } from '../modules/contracts/index.js';
import { projectStatus } from '../modules/app/index.js';
import { initProject } from '../tools/init.js';
import { validateContracts, styleSummary } from '../tools/validate.js';
import { runDoctorChecks } from '../tools/doctor.js';
import { runAndSaveBenchmarks } from '../tools/bench.js';
import { captureOutput } from './capture.js';
import type { ToolContext } from './tools-parts.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

const ANSI_PATTERN = /\x1b\[[0-9;]*m/g;

function textResult(lines: string[], failed: boolean): CallToolResult {
  const text = lines.join('\n').replace(ANSI_PATTERN, '').trim() || '(no output)';
  return { content: [{ type: 'text', text }], isError: failed || undefined };
}

export function registerProjectTools({ targetDir, registerNativTool }: ToolContext): void {
  // ─── Workspace tools ───────────────────────────────────────────────────────

  registerNativTool(
    'init',
    {
      description: 'Scaffold the .ai/ workflow (contracts, master plan, sub-agents, directives). Never overwrites ' +
        'existing files. mode "lite" writes state only (empty plan, no contracts); "full" is the default.',
      inputSchema: { mode: z.enum(['lite', 'full']).optional().describe('lite or full (default full)') },
    },
    async ({ mode }) => {
      const run = initProject(targetDir, { force: false, lite: mode === 'lite' });
      return textResult([...run.errors, ...run.lines], run.failed);
    },
  );

  registerNativTool(
    'status',
    {
      description: 'Summarize execution progress across all milestones and tasks.',
      inputSchema: {},
    },
    async () => {
      const run = projectStatus(path.resolve(targetDir), {}, styleSummary);
      return textResult([...run.errors, ...run.lines], run.failed);
    },
  );

  registerNativTool(
    'validate',
    {
      description:
        'Read-only integrity check of the .ai/ contracts, master plan, spec references and role guides. ' +
        'Returns only problems (✖ errors, ⚠ warnings) and the verdict; an error result means a contract is missing ' +
          'or malformed.',
      inputSchema: {},
    },
    async () => {
      const { lines, failed } = validateContracts(targetDir);
      const problems = lines
        .join('\n')
        .replace(ANSI_PATTERN, '')
        .split('\n')
        .filter((line) => /[✖⚠]/.test(line) && !/validation failed with errors/i.test(line))
        .map((line) => line.trim());
      const verdict = failed ? 'Validation failed.' : 'All contracts are valid.';
      return textResult([...problems, verdict], failed);
    },
  );

  registerNativTool(
    'doctor',
    {
      description:
        'Read-only health check of the Claude Code integration: MCP server, hooks, permissions, agents, enforcement ' +
          'mode and provider availability (JSON). ' +
        'Reports drift but never repairs it; repairing is `nativ doctor --fix` in a terminal.',
      inputSchema: {},
    },
    async () => {
      const { lines } = await runDoctorChecks(targetDir, { json: true });
      return textResult(lines, false);
    },
  );

  // ─── Test generation ─────────────────────────────────────────────────────

  registerNativTool(
    'test_gen',
    {
      description:
        'Generate API contract and DB integrity test suites from .ai/api_contracts.json and .ai/db_schema.json ' +
          '(JSON result). ' +
        'Writes into the project unless dryRun is true; never overwrites files it did not generate.',
      inputSchema: {
        output: z.string().optional().describe('Output directory relative to the project (default tests/contract)'),
        framework: z
          .enum(TEST_FRAMEWORKS as [string, ...string[]])
          .optional()
          .describe('Test framework (default vitest)'),
        baseUrl: z.string().optional().describe('Base URL the API suites call (default http://localhost:3000)'),
        dryRun: z.boolean().optional().describe('Return the generated files without writing them'),
      },
    },
    async ({ output, framework, baseUrl, dryRun }) => {
      if (output) {
        const rel = path.relative(targetDir, path.resolve(targetDir, output));
        if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
          const text = 'Error: output must be a subdirectory of the project.';
          return { content: [{ type: 'text', text }], isError: true };
        }
      }
      const out = testGenJson(runTestGeneration(targetDir, { output, framework, baseUrl, dryRun }));
      return captureOutput(async () => {
        console.log(out.text);
        if (out.failed) process.exitCode = 1;
      });
    },
  );

  // ─── Synthetic Benchmark Matrix ──────────────────────────────────────────

  registerNativTool(
    'bench',
    {
      description:
        'Run synthetic evaluation benchmarks across concurrency, invariants, verifications, and telemetry (JSON ' +
          'report).',
      inputSchema: {
        scenario: z
          .enum(['all', 'concurrency', 'governor', 'verification', 'telemetry', 'e2e'])
          .optional()
          .describe('Target scenario to benchmark (default all)'),
        concurrency: z.number().optional().describe('Number of simulated concurrent agent workers (default 6)'),
      },
    },
    async ({ scenario, concurrency }) => {
      try {
        const { report } = await runAndSaveBenchmarks(targetDir, { scenario, concurrency, json: true });
        return textResult([JSON.stringify(report, null, 2)], report.summary.failedScenarios > 0);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return textResult([`\n✖ Benchmark suite failed: ${message}`], true);
      }
    },
  );
}

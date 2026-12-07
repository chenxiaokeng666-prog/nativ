import path from 'node:path';
import { z } from 'zod';
import { runInit } from '../commands/init.js';
import { runStatus } from '../commands/status.js';
import { runValidate } from '../commands/validate.js';
import { runDoctor } from '../commands/doctor.js';
import { runTestGen } from '../commands/test-gen.js';
import { runBench } from '../commands/bench.js';
import { TEST_FRAMEWORKS } from '../core/test-generator-types.js';
import { captureOutput } from './capture.js';
import type { ToolContext } from './tools-parts.js';

export function registerProjectTools({ targetDir, registerNativTool }: ToolContext): void {
  // ─── Workspace tools ───────────────────────────────────────────────────────

  registerNativTool(
    'init',
    {
      description: 'Scaffold the .ai/ workflow (contracts, master plan, sub-agents, directives). Never overwrites ' +
        'existing files.',
      inputSchema: {},
    },
    () => captureOutput(() => runInit(targetDir, { force: false })),
  );

  registerNativTool(
    'status',
    {
      description: 'Summarize execution progress across all milestones and tasks.',
      inputSchema: {},
    },
    () => captureOutput(() => runStatus(targetDir)),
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
      const result = await captureOutput(() => runValidate(targetDir));
      const text = result.content[0]?.type === 'text' ? result.content[0].text : '';
      const problems = text
        .split('\n')
        .filter((line) => /[✖⚠]/.test(line) && !/validation failed with errors/i.test(line))
        .map((line) => line.trim());
      const verdict = result.isError ? 'Validation failed.' : 'All contracts are valid.';
      return { ...result, content: [{ type: 'text', text: [...problems, verdict].join('\n') }] };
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
    () => captureOutput(async () => runDoctor(targetDir, { json: true }), { errorOnExitCode: false }),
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
      return captureOutput(() => runTestGen(targetDir, { output, framework, baseUrl, dryRun, json: true }));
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
    async ({ scenario, concurrency }) =>
      captureOutput(() => runBench(targetDir, { scenario, concurrency, json: true })),
  );
}

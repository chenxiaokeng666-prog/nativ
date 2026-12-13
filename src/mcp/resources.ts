import fs from 'node:fs';
import path from 'node:path';
import { resolveState, statePath } from '../modules/state/index.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ReadResourceResult } from '@modelcontextprotocol/sdk/types.js';

export const MCP_RESOURCES = [
  { name: 'context', uris: ['nativ://context'], state: 'context' as const, mimeType: 'text/markdown', description: 'Project context, tech stack and guardrails (.ai/context.md)' },
  { name: 'master-plan', uris: ['nativ://master-plan'], state: 'plan' as const, mimeType: 'application/json', description: 'Milestones, tasks and their status (.ai/master_plan.json)' },
  { name: 'db-schema', uris: ['nativ://db-schema'], state: 'dbSchema' as const, mimeType: 'application/json', description: 'Database schema contract (.ai/db_schema.json)' },
  { name: 'api-contracts', uris: ['nativ://api-contracts'], state: 'apiContracts' as const, mimeType: 'application/json', description: 'API route and schema contracts (.ai/api_contracts.json)' },
  { name: 'escalation', uris: ['nativ://escalation'], state: 'escalations' as const, mimeType: 'application/json', description: 'Tier-1 escalation records (.ai/escalation.json)' },
  { name: 'code-style', uris: ['nativ://code-style'], state: 'codeStyle' as const, mimeType: 'application/json', description: 'Code style contract, read only (.ai/code_style.json)' },
  { name: 'telemetry', uris: ['nativ://telemetry'], state: 'telemetry' as const, mimeType: 'application/json', description: 'Execution duration, token usage and cost telemetry (.ai/telemetry.json)' },
] as const;

export function registerMcpResources(server: McpServer, targetDir: string): void {
  for (const res of MCP_RESOURCES) {
    for (const uriStr of res.uris) {
      server.registerResource(
        res.name,
        uriStr,
        { mimeType: res.mimeType, description: res.description },
        async (uri): Promise<ReadResourceResult> => {
          const filePath = statePath(resolveState(targetDir), res.state);
          let text: string;
          if (fs.existsSync(filePath)) {
            text = fs.readFileSync(filePath, 'utf8');
          } else if (res.name === 'escalation') {
            text = JSON.stringify({ escalations: [] }, null, 2);
          } else if (res.name === 'code-style') {
            const hint = 'No .ai/code_style.json yet. Run nativ style scan in a terminal.';
            text = JSON.stringify({ version: 1, missing: true, hint }, null, 2);
          } else if (res.name === 'telemetry') {
            text = JSON.stringify(
              {
                version: '1.0.0',
                summary: {
                  totalTasksCompleted: 0,
                  totalDurationMs: 0,
                  estimatedTotalTokens: 0,
                  estimatedTotalCostUsd: 0,
                  verificationPassRate: 1.0,
                  circuitBreakerTrips: 0,
                },
                tasks: [],
              },
              null,
              2
            );
          } else {
            throw new Error(`${path.basename(filePath)} not found in ${targetDir}. Run nativ_init first.`);
          }
          return { contents: [{ uri: uri.href, mimeType: res.mimeType, text }] };
        },
      );
    }
  }
}

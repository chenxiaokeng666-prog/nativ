import fs from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { packageVersion } from '../core/version.js';
import { MCP_TOOLS, resolveState, worktreeDirFor } from '../modules/state/index.js';
import { loadSettings, toolPartError } from '../modules/settings/index.js';
import { registerMcpResources, MCP_RESOURCES } from './resources.js';
import { registerTaskTools } from './tools-task.js';
import { registerWorktreeTools } from './tools-worktree.js';
import { registerPlanTools } from './tools-plan.js';
import { registerProjectTools } from './tools-project.js';
import { registerPartTools } from './tools-parts.js';

import { captureOutput } from './capture.js';
import { DECIDE_KINDS, decideProposal } from '../modules/app/index.js';
import type { KeyProvider } from '../modules/guards/index.js';

export { captureOutput } from './capture.js';

const DECIDE_INPUT = {
  kind: z.enum(DECIDE_KINDS), id: z.string(), decision: z.enum(['approve', 'reject']),
  goal: z.string().optional(), serves: z.string().optional(), source: z.string().optional(),
  risk: z.string().optional(), reason: z.string().max(300).optional(),
};

// Runs the decision and prints it; the capture turns the lines into the tool text.
async function runDecideTool(a: any, dir: string, grantKey?: KeyProvider): Promise<void> {
  const out = decideProposal({ ...a, dir, grantKey, args: `${a.kind} ${a.id} ${a.decision}` });
  out.lines.forEach((l) => (l.err ? console.error(l.text) : console.log(l.text)));
  if (out.failed) process.exitCode = 1;
}
export { registerMcpResources, MCP_RESOURCES } from './resources.js';
export { ESCALATION_TYPES } from './tools-parts.js';

/**
 * Resolve the one worktree a task may be gated in: the resolver's task worktree.
 * Any other path, a missing folder or a symlink escape is refused.
 */
export function resolveTaskWorktree(root: string, taskId: string, requested: string): string {
  const loc = resolveState(root);
  const expected = worktreeDirFor(loc, taskId);
  if (path.resolve(root, requested) !== expected) {
    throw new Error(`worktree must be ${expected}`);
  }
  if (!fs.existsSync(expected)) {
    throw new Error(`worktree does not exist: ${expected}`);
  }
  const realBase = fs.realpathSync(loc.worktreesDir);
  if (fs.realpathSync(expected) !== path.join(realBase, `task-${taskId}`)) {
    throw new Error('worktree resolves outside the project');
  }
  return expected;
}

/**
 * Folder to gate a task in: an explicit worktree is validated (and may throw); without one,
 * the task's own worktree if it passes the same checks, else the project root.
 */
export function chooseCompleteDir(root: string, taskId: string, requested?: string): string {
  if (requested) return resolveTaskWorktree(root, taskId, requested);
  try {
    return resolveTaskWorktree(root, taskId, worktreeDirFor(resolveState(root), taskId));
  } catch {
    return path.resolve(root);
  }
}

/**
 * Native MCP (Model Context Protocol) server for Nativ over stdio.
 *
 * stdout is reserved for JSON-RPC frames, so the existing CLI handlers (which print via console.*)
 * run inside `captureOutput`, which collects their output and returns it as tool content.
 * Air-gap: only masked, structure-only commands are exposed. `db sync`, `db ui` and `init --force`
 * are intentionally absent, and every tool is bound to the server's project root.
 */
export function createMcpServer(targetDirArg?: string, grantKey?: KeyProvider): McpServer {
  const targetDir = path.resolve(targetDirArg || process.cwd());
  const server = new McpServer({ name: 'nativ', version: packageVersion() });

  const allowedTools = new Set(Object.values(MCP_TOOLS));
  const registered = new Set<string>();

  function registerNativTool(
    baseName: string,
    meta: { description: string; inputSchema: Record<string, z.ZodTypeAny> },
    handler: (args: any) => Promise<CallToolResult>,
  ) {
    if (!allowedTools.has(baseName)) throw new Error(`MCP tool ${baseName} is not in the command policy`);
    registered.add(baseName);
    const gated = async (args: any): Promise<CallToolResult> => {
      const off = toolPartError(loadSettings(targetDir).parts, baseName);
      if (off) return { isError: true, content: [{ type: 'text', text: off }] };
      return handler(args);
    };
    server.registerTool(`nativ_${baseName}`, meta as any, gated);
  }

  const ctx = { targetDir, registerNativTool, chooseCompleteDir };
  registerTaskTools(ctx);
  registerWorktreeTools(ctx);
  registerPlanTools(ctx);
  registerProjectTools(ctx);
  registerPartTools(ctx);
  registerNativTool(
    'decide',
    {
      description: 'PM only: approve or reject a lesson, plan-change or escalation. Needs a PM grant.',
      inputSchema: DECIDE_INPUT,
    },
    (a) => captureOutput(() => runDecideTool(a, targetDir, grantKey)),
  );

  registerMcpResources(server, targetDir);
  const missing = [...allowedTools].filter((t) => !registered.has(t));
  if (missing.length) throw new Error(`MCP tools in the command policy but not registered: ${missing.join(", ")}`);

  return server;
}

export async function startMcpServer(targetDirArg?: string): Promise<void> {
  // Keep stray console.log calls off stdout, which carries the JSON-RPC stream.
  console.log = console.info = console.error;

  const server = createMcpServer(targetDirArg);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`Nativ MCP server running on stdio (project: ${path.resolve(targetDirArg || process.cwd())})`);
}

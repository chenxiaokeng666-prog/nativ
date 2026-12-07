import { z } from 'zod';
import {
  runWorktreeCreate,
  runWorktreeList,
  runWorktreeMerge,
  runWorktreeRemove,
} from '../commands/worktree.js';
import { captureOutput } from './capture.js';
import type { ToolContext } from './tools-parts.js';

export function registerWorktreeTools({ targetDir, registerNativTool }: ToolContext): void {
  registerNativTool(
    'worktree_create',
    {
      description: 'Create an isolated Git worktree branch for a task with mounted .ai/ contracts (JSON).',
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID, e.g. task-12'),
      },
    },
    ({ taskId }) => captureOutput(() => runWorktreeCreate(taskId, targetDir, { json: true })),
  );

  registerNativTool(
    'worktree_list',
    {
      description: 'List active agent Git worktrees and their branch mapping (JSON).',
      inputSchema: {},
    },
    () => captureOutput(() => runWorktreeList(targetDir, { json: true })),
  );

  registerNativTool(
    'worktree_merge',
    {
      description: 'Merge an agent worktree branch into the base branch (enforces Safe Merge Gatekeeper unless ' +
        'force is true).',
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID, e.g. task-12'),
        force: z.boolean().optional().describe('Bypass Safe Merge Gatekeeper checks'),
      },
    },
    ({ taskId, force }) => captureOutput(() => runWorktreeMerge(taskId, targetDir, { force, json: true })),
  );

  registerNativTool(
    'worktree_remove',
    {
      description: 'Safely remove an agent worktree and discard its branch without merging.',
      inputSchema: {
        taskId: z.string().min(1).describe('Task ID, e.g. task-12'),
        force: z.boolean().optional().describe('Force removal'),
      },
    },
    ({ taskId, force }) => captureOutput(() => runWorktreeRemove(taskId, targetDir, { force, json: true })),
  );
}

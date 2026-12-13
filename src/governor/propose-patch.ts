// Contract patch proposals: parse the request, ask the governor, shape the verdict for tools.
import path from 'node:path';
import { ContractGovernor, type ContractPatch, type GovernorVerdict } from './index.js';

export interface ProposePatchOptions {
  taskId: string;
  target: 'db_schema' | 'api_contracts';
  operation: 'ADD' | 'ALTER' | 'DROP' | 'RENAME';
  path: string;
  value?: any;
  reason: string;
  baseHash?: string;
}

// A string value is read as JSON when it parses; otherwise it stays a plain string.
function parseValue(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/** Evaluates one patch; an approved one is merged into the contract by the governor. */
export function proposePatch(targetDirArg: string | undefined, options: ProposePatchOptions): GovernorVerdict {
  const targetDir = path.resolve(targetDirArg || process.cwd());
  const patch: ContractPatch = {
    taskId: options.taskId,
    target: options.target,
    operation: options.operation,
    path: options.path,
    value: parseValue(options.value),
    reason: options.reason || 'No reason provided',
    baseHash: options.baseHash,
  };
  return ContractGovernor.evaluate(targetDir, patch);
}

/** JSON text of a verdict; a refused patch counts as failed. */
export function proposePatchJson(verdict: GovernorVerdict): { text: string; failed: boolean } {
  return { text: JSON.stringify(verdict, null, 2), failed: !verdict.approved };
}

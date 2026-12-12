// nativ unsetup: remove the project files nativ wrote, after a typed yes. Human only.
import path from 'node:path';
import readline from 'node:readline/promises';
import pc from 'picocolors';
import { refuseHeadless } from '../core/human-gate.js';
import { planUnsetup, applyUnsetup } from '../core/setup/unsetup-planner.js';
import type { UnsetupPlan } from '../core/setup/unsetup-planner.js';
import { isTypedYes } from './migrate.js';

/** Test hooks: a fixed terminal flag and answer instead of the real terminal. */
export interface UnsetupIo {
  interactive?: boolean;
  ask?: (question: string) => Promise<string>;
}

async function askLine(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

function printPlan(plan: UnsetupPlan): void {
  console.log('These changes would be made:');
  for (const a of plan.actions) console.log(`  ${a.kind === 'delete' ? 'delete ' : 'edit   '} ${a.path}  (${a.detail})`);
  for (const k of plan.kept) console.log(pc.dim(`  keep    ${k}  (edited by a person)`));
}

function refused(io: UnsetupIo): boolean {
  if (io.interactive === undefined) return refuseHeadless('nativ unsetup');
  if (io.interactive) return false;
  console.error(pc.red('✖ nativ unsetup needs an interactive terminal; agents cannot run it.'));
  process.exitCode = 1;
  return true;
}

export async function runUnsetup(targetDir?: string, io: UnsetupIo = {}): Promise<void> {
  const plan = planUnsetup(path.resolve(targetDir || process.cwd()));
  if (plan.actions.length === 0) {
    console.log('Nothing to remove: this project holds no nativ-managed files.');
    return;
  }
  printPlan(plan);
  if (refused(io)) return;
  const answer = await (io.ask ?? askLine)('Type yes to remove these: ');
  if (!isTypedYes(answer)) {
    console.error(pc.red('✖ Not confirmed; nothing was changed.'));
    process.exitCode = 1;
    return;
  }
  applyUnsetup(plan);
  console.log(pc.green(`✔ Removed nativ's part of ${plan.actions.length} files; your own content is untouched.`));
}

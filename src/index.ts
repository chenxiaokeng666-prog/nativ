import { Command } from 'commander';
// Type only: the lazy wrappers stay out of the static import graph (test-lazy-commands reads this line).
import type * as LazyWrappers from './commands/registry.js';
import { buildCli } from './commands/registry/build-cli.js';
import { ALL_GROUPS, ALL_RECORDS } from './commands/registry/index.js';
import { packageVersion } from './core/version.js';
import { registerContractUndo } from './modules/contracts/index.js';

export type { LazyWrappers };

export function createProgram(): Command {
  const program = new Command();

  program
    .name('nativ')
    .description('Role-based multi-agent workflow harness: Claude Code by default, other AI agents pluggable')
    .version(packageVersion());

  buildCli(program, ALL_RECORDS, ALL_GROUPS);

  return program;
}

export async function run() {
  registerContractUndo();
  const program = createProgram();
  await program.parseAsync(process.argv);
}

import { Command } from 'commander';
import { buildCli } from './commands/registry/build-cli.js';
import { ALL_GROUPS, ALL_RECORDS } from './commands/registry/index.js';
import { packageVersion } from './core/version.js';
import { registerContractUndo } from './modules/contracts/index.js';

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

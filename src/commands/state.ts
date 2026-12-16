// nativ where [--json] and nativ forget: show or remove the state kept outside the project.
import path from 'node:path';
import pc from 'picocolors';
import { resolveStateHome } from '../modules/state/index.js';
import { whereReport, planForget, applyForget } from '../modules/app/index.js';
import readline from 'node:readline/promises';
import { refuseHeadless } from '../modules/gate/index.js';

export interface WhereOptions {
  json?: boolean;
}

async function askTyped(question: string, expected: string): Promise<boolean> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim() === expected;
  } finally {
    rl.close();
  }
}

function megabytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function runWhere(dir?: string, options: WhereOptions = {}) {
  const report = whereReport(path.resolve(dir || process.cwd()));
  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
    return report;
  }
  if (report.mode === 'unmanaged') {
    console.log('Mode: not set up (run nativ init)');
    console.log(`Project folder: ${report.projectRoot}`);
    console.log(`Notes folder (kept until init): ${report.notesDir}`);
    if (report.registryNote) console.log(report.registryNote);
    return report;
  }
  console.log(`Mode: ${report.mode}`);
  console.log(`Project root: ${report.projectRoot}`);
  console.log(`Project id: ${report.projectId ?? 'none'}`);
  console.log(`State folder: ${report.stateDir}`);
  console.log(`Worktrees folder: ${report.worktreesDir}`);
  console.log(`Size: ${megabytes(report.sizeBytes)}`);
  console.log(`Legacy folder in project: ${report.legacyFolderExists ? 'yes' : 'no'}`);
  return report;
}

export async function runForget(dir?: string): Promise<void> {
  if (refuseHeadless('nativ forget')) return;
  const home = resolveStateHome();
  const plan = planForget(path.resolve(dir || process.cwd()), home);
  if (!plan.ok) {
    console.error(pc.red(`✖ ${plan.reason}`));
    process.exitCode = 1;
    return;
  }
  console.log('This will remove:');
  console.log(`  ${plan.loc.stateDir}`);
  console.log(`  ${plan.loc.worktreesDir}`);
  console.log(`  the registry entry and nativ.projectId (${megabytes(plan.sizeBytes)} in total)`);
  console.log('Your working tree is not touched.');
  if (!(await askTyped(`Type the project id (${plan.projectId}) to continue: `, plan.projectId))) {
    console.error(pc.red('✖ Not confirmed; nothing was removed.'));
    process.exitCode = 1;
    return;
  }
  applyForget(plan, home);
  console.log(pc.green(`✔ Forgot ${plan.projectId}.`));
}

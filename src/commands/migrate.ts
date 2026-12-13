// nativ migrate: --dry-run, --copy, --verify, and the human-only --remove-old.
import path from 'node:path';
import pc from 'picocolors';
import { migrateDryRun, migrateCopy, migrateVerify, migrateAuto, planRemoveOld, applyRemoveOld } from '../modules/app/index.js';
import readline from 'node:readline/promises';
import { refuseHeadless } from '../modules/gate/index.js';

export interface MigrateOptions {
  dryRun?: boolean;
  copy?: boolean;
  verify?: boolean;
  auto?: boolean;
  removeOld?: boolean;
  json?: boolean;
}

function fail(message: string): void {
  console.error(pc.red(`✖ ${message}`));
  process.exitCode = 1;
}

function chosenStep(options: MigrateOptions): 'dry-run' | 'copy' | 'verify' | null {
  const steps = [
    options.dryRun && 'dry-run', options.copy && 'copy', options.verify && 'verify',
  ].filter(Boolean) as ('dry-run' | 'copy' | 'verify')[];
  return steps.length === 1 ? steps[0] : null;
}

function printListing(options: MigrateOptions, dir: string): void {
  const listing = migrateDryRun(dir);
  if (options.json) {
    console.log(JSON.stringify(listing, null, 2));
  } else {
    for (const f of listing.files) console.log(`${f.side}/${f.path}  ${f.size} B`);
    console.log(`${listing.files.length} files, ${listing.totalBytes} bytes -> ${listing.targetDir}`);
    for (const b of listing.blockers) console.log(pc.yellow(`Blocked: ${b}`));
    for (const w of listing.warnings ?? []) console.log(pc.yellow(`⚠ ${w}`));
  }
  if (listing.blockers.length) process.exitCode = 1;
}

function printVerify(options: MigrateOptions, dir: string): void {
  const report = migrateVerify(dir);
  if (options.json) console.log(JSON.stringify(report, null, 2));
  else if (report.ok) console.log(pc.green(`✔ ${report.checked} files match; the copy is verified.`));
  else report.problems.forEach((p) => console.log(pc.red(`✖ ${p}`)));
  if (!report.ok) process.exitCode = 1;
}

/** Only the exact lowercase word "yes" (spaces around it ignored) allows the move. */
export function isTypedYes(answer: string): boolean {
  return answer.trim() === 'yes';
}

async function askTypedYes(question: string): Promise<boolean> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return isTypedYes(await rl.question(question));
  } finally {
    rl.close();
  }
}

async function removeOld(dir: string): Promise<void> {
  if (refuseHeadless('nativ migrate --remove-old')) return;
  const plan = planRemoveOld(dir);
  if (!plan.ok) return fail(plan.reason);
  if (plan.resume) console.log('An earlier run stopped partway; finishing it now.');
  else console.log(`Verified ${plan.checked} files. These will be moved to the trash:`);
  plan.paths.forEach((p) => console.log(`  ${p}`));
  console.log('The nativ block in .gitignore will be removed; your own lines stay.');
  if (!(await askTypedYes('Type yes to continue: '))) return fail('Not confirmed; nothing was moved.');
  try {
    applyRemoveOld(plan);
  } catch (err) {
    // The message says what to close; the journal records that the moves were rolled back.
    return fail(`${(err as Error).message} Any folder already moved was put back.`);
  }
  console.log(pc.green('✔ Old folders moved to the trash; state is now served from outside.'));
}

function runAuto(options: MigrateOptions, dir: string): void {
  const result = migrateAuto(dir);
  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    for (const s of result.steps) console.log(`${s.ok ? pc.green('✔') : pc.red('✖')} ${s.name}: ${s.detail}`);
    for (const w of result.warnings) console.log(pc.yellow(`⚠ ${w}`));
  }
  if (result.stoppedAt) {
    process.exitCode = 1;
    return;
  }
  console.log('Close all agent sessions for this project before removing the old folders.');
  console.log(`Then run this yourself: ${result.removeOldCommand}`);
}

export async function runMigrate(targetDir?: string, options: MigrateOptions = {}): Promise<void> {
  const dir = path.resolve(targetDir || process.cwd());
  try {
    if (options.removeOld) return await removeOld(dir);
  } catch (err) {
    return fail((err as Error).message);
  }
  if (options.auto) {
    try {
      return runAuto(options, dir);
    } catch (err) {
      return fail((err as Error).message);
    }
  }
  const step = chosenStep(options);
  if (!step) return fail('Choose exactly one of --dry-run, --copy or --verify.');
  try {
    if (step === 'dry-run') return printListing(options, dir);
    if (step === 'verify') return printVerify(options, dir);
    const manifest = migrateCopy(dir);
    console.log(pc.green(`✔ Copied ${manifest.files.length} files for ${manifest.projectId}. Run --verify next.`));
  } catch (err) {
    fail((err as Error).message);
  }
}

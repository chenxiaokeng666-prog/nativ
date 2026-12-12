// nativ migrate: --dry-run, --copy, --verify. Removing the old folders is a later, human-only step.
import path from 'node:path';
import pc from 'picocolors';
import { migrateDryRun, migrateCopy, migrateVerify } from '../modules/app/index.js';

export interface MigrateOptions {
  dryRun?: boolean;
  copy?: boolean;
  verify?: boolean;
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

export function runMigrate(targetDir?: string, options: MigrateOptions = {}): void {
  const dir = path.resolve(targetDir || process.cwd());
  if (options.removeOld) return fail('--remove-old is not available yet.');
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

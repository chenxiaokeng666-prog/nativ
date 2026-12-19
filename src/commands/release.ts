// nativ release plan [--json]: the next version and a changelog draft.
import path from 'node:path';
import readline from 'node:readline/promises';
import pc from 'picocolors';
import { planRelease, prepareRelease, publishRelease } from '../modules/release/index.js';
import { isInteractive } from '../modules/gate/index.js';
import { isTypedYes } from './migrate.js';

export interface ReleasePlanOptions {
  json?: boolean;
}

export function runReleasePlan(dir?: string, options: ReleasePlanOptions = {}) {
  const result = planRelease(path.resolve(dir || process.cwd()));
  if (options.json) {
    console.log(JSON.stringify(result, null, 2));
  } else if (!result.ok) {
    console.error(pc.red(`✖ ${result.error}`));
    for (const t of result.unknown ?? []) console.error(`  ${t.id}: ${t.title}`);
  } else {
    printPlan(result);
  }
  if (!result.ok) process.exitCode = 1;
  return result;
}

function printPlan(plan: Extract<ReturnType<typeof planRelease>, { ok: true }>) {
  console.log(`Last tag: ${plan.lastTag ?? 'none'}`);
  if (!plan.next) {
    console.log('No release needed: only internal changes.');
    return;
  }
  console.log(`Next version: ${plan.next} (${plan.bump})`);
  console.log(`\n${plan.markdown}`);
}

export function runReleasePrepare(dir?: string) {
  const result = prepareRelease(path.resolve(dir || process.cwd()));
  if (!result.ok) {
    console.error(pc.red(`✖ ${result.error}`));
    process.exitCode = 1;
    return result;
  }
  console.log(pc.green(`✔ Prepared ${result.version} on ${result.branch} (one commit, no tag, no push).`));
  if (result.keptUnreleased) {
    console.log('Kept the existing Unreleased section as written. Check CHANGELOG.md before publishing.');
  }
  console.log('A human publishes it with: nativ release publish');
  return result;
}

async function askTypedYes(): Promise<boolean> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return isTypedYes(await rl.question('Type yes to tag and push: '));
  } finally {
    rl.close();
  }
}

export interface ReleasePublishIo {
  interactive?: boolean;
  ask?: () => Promise<boolean>;
}

// Human only: refused for any agent role, with no flag to skip the typed yes.
function publishRefused(io: ReleasePublishIo): boolean {
  if (process.env.NATIV_ROLE?.trim()) {
    console.error(pc.red('✖ nativ release publish is human only; NATIV_ROLE is set.'));
  } else if (io.interactive === undefined ? !isInteractive() : !io.interactive) {
    console.error(pc.red('✖ nativ release publish needs an interactive terminal; agents cannot run it.'));
  } else {
    return false;
  }
  process.exitCode = 1;
  return true;
}

export async function runReleasePublish(dir?: string, io: ReleasePublishIo = {}) {
  if (publishRefused(io)) return;
  const show = (version: string, markdown: string) => console.log(`Version ${version}\n\n${markdown}\n`);
  const result = await publishRelease(path.resolve(dir || process.cwd()), show, io.ask ?? askTypedYes);
  if (!result.ok) {
    console.error(pc.red(`✖ ${result.error}`));
    process.exitCode = 1;
    return;
  }
  console.log(pc.green(`✔ Pushed ${result.tag}. CI publishes it.`));
}

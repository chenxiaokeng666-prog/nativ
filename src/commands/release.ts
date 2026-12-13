// nativ release plan [--json]: the next version and a changelog draft.
import path from 'node:path';
import pc from 'picocolors';
import { planRelease } from '../modules/release/index.js';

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

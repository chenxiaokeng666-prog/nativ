// Lazy entry points for commands that pull in the Studio server, database or runner code.
// Each wrapper loads its module on first call, so starting the CLI stays cheap.
import path from 'node:path';
import { loadSettings, requirePart, type PartId } from '../modules/settings/index.js';

type Args<T extends (...a: never[]) => unknown> = Parameters<T>;

// First argument of every wrapped command is the optional project folder.
function gate(id: PartId, dir?: string) {
  requirePart(loadSettings(path.resolve(dir || process.cwd())).parts, id);
}

type DbModule = typeof import('./db.js');
type QueueModule = typeof import('./queue.js');
type RunsModule = typeof import('./runs.js');

export async function runDbStatus(...a: Args<DbModule['runDbStatus']>) {
  gate('db', a[0] as string | undefined);
  return (await import('./db.js')).runDbStatus(...a);
}

export async function runDbInspect(...a: Args<DbModule['runDbInspect']>) {
  gate('db', a[0] as string | undefined);
  return (await import('./db.js')).runDbInspect(...a);
}

export async function runDbDiff(...a: Args<DbModule['runDbDiff']>) {
  gate('db', a[0] as string | undefined);
  return (await import('./db.js')).runDbDiff(...a);
}

export async function runDbSync(...a: Args<DbModule['runDbSync']>) {
  gate('db', a[0] as string | undefined);
  return (await import('./db.js')).runDbSync(...a);
}

export async function runDbUi(...a: Args<DbModule['runDbUi']>) {
  gate('db', a[0] as string | undefined);
  return (await import('./db.js')).runDbUi(...a);
}

export async function runStudio(...a: Args<DbModule['runDbUi']>) {
  gate('studio', a[0] as string | undefined);
  return (await import('./db.js')).runDbUi(...a);
}

export async function runQueueStart(...a: Args<QueueModule['runQueueStart']>) {
  gate('queue', a[0] as string | undefined);
  return (await import('./queue.js')).runQueueStart(...a);
}

export async function runQueueStop(...a: Args<QueueModule['runQueueStop']>) {
  gate('queue', a[0] as string | undefined);
  return (await import('./queue.js')).runQueueStop(...a);
}

export async function runQueuePause(...a: Args<QueueModule['runQueuePause']>) {
  gate('queue', a[0] as string | undefined);
  return (await import('./queue.js')).runQueuePause(...a);
}

export async function runQueueStatus(...a: Args<QueueModule['runQueueStatus']>) {
  gate('queue', a[0] as string | undefined);
  return (await import('./queue.js')).runQueueStatus(...a);
}

export async function runRunsList(...a: Args<RunsModule['runRunsList']>) {
  gate('queue', a[0] as string | undefined);
  return (await import('./runs.js')).runRunsList(...a);
}

export async function runRunsShow(...a: Args<RunsModule['runRunsShow']>) {
  gate('queue', a[0] as string | undefined);
  return (await import('./runs.js')).runRunsShow(...a);
}

export async function runMcp(...a: Args<typeof import('./mcp.js')['runMcp']>) {
  return (await import('./mcp.js')).runMcp(...a);
}

export async function runParts(...a: Args<typeof import('./parts.js')['runParts']>) {
  return (await import('./parts.js')).runParts(...a);
}

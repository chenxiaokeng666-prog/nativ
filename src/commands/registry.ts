// Lazy entry points for commands that pull in the Studio server, database or runner code.
// Each wrapper loads its module on first call, so starting the CLI stays cheap.
type Args<T extends (...a: never[]) => unknown> = Parameters<T>;

type DbModule = typeof import('./db.js');
type QueueModule = typeof import('./queue.js');
type RunsModule = typeof import('./runs.js');

export async function runDbStatus(...a: Args<DbModule['runDbStatus']>) {
  return (await import('./db.js')).runDbStatus(...a);
}

export async function runDbInspect(...a: Args<DbModule['runDbInspect']>) {
  return (await import('./db.js')).runDbInspect(...a);
}

export async function runDbDiff(...a: Args<DbModule['runDbDiff']>) {
  return (await import('./db.js')).runDbDiff(...a);
}

export async function runDbSync(...a: Args<DbModule['runDbSync']>) {
  return (await import('./db.js')).runDbSync(...a);
}

export async function runDbUi(...a: Args<DbModule['runDbUi']>) {
  return (await import('./db.js')).runDbUi(...a);
}

export async function runQueueStart(...a: Args<QueueModule['runQueueStart']>) {
  return (await import('./queue.js')).runQueueStart(...a);
}

export async function runQueueStop(...a: Args<QueueModule['runQueueStop']>) {
  return (await import('./queue.js')).runQueueStop(...a);
}

export async function runQueuePause(...a: Args<QueueModule['runQueuePause']>) {
  return (await import('./queue.js')).runQueuePause(...a);
}

export async function runQueueStatus(...a: Args<QueueModule['runQueueStatus']>) {
  return (await import('./queue.js')).runQueueStatus(...a);
}

export async function runRunsList(...a: Args<RunsModule['runRunsList']>) {
  return (await import('./runs.js')).runRunsList(...a);
}

export async function runRunsShow(...a: Args<RunsModule['runRunsShow']>) {
  return (await import('./runs.js')).runRunsShow(...a);
}

export async function runMcp(...a: Args<typeof import('./mcp.js')['runMcp']>) {
  return (await import('./mcp.js')).runMcp(...a);
}

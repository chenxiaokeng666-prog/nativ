#!/usr/bin/env node

// Claude Code runs `nativ hook check` before every file write, so those two commands skip loading the whole CLI
// (every command and database driver, roughly half a second) and import only what they need. Everything else
// goes through the full program exactly as before.
const [, , group, subcommand, ...rest] = process.argv;

if (group === 'hook' && (subcommand === 'check' || subcommand === 'context')) {
  // `--cli <name>` (or `--cli=<name>`) names the calling CLI; the optional targetDir is the first other argument.
  const at = rest.indexOf('--cli');
  const inline = rest.find((arg) => arg.startsWith('--cli='));
  const cli = inline ? inline.slice(6) || undefined : at === -1 ? undefined : rest[at + 1];
  const valueAt = at === -1 ? -1 : at + 1;
  const targetDir = rest.find((arg, i) => !arg.startsWith('-') && i !== valueAt);
  try {
    if (subcommand === 'check') {
      const { runHookCheck } = await import('../dist/commands/hook.js');
      await runHookCheck(targetDir, { cli });
    } else {
      const { runSessionContext } = await import('../dist/core/setup-assets.js');
      runSessionContext(targetDir, undefined, { fromPlugin: rest.includes('--from-plugin'), dialect: cli });
    }
  } catch (err) {
    // A hook must never fail the tool call it guards.
    process.stderr.write(`nativ hook ${subcommand}: ${err instanceof Error ? err.message : String(err)}; allowing.\n`);
  }
  // No process.exit(): on Windows a pipe write is asynchronous and exiting here could cut the decision short.
  // A check keeps exit code 2, its deny for CLIs that read the code (Cursor, OpenCode) and its fail-closed path.
  process.exitCode = subcommand === 'check' && process.exitCode === 2 ? 2 : 0;
} else if (group === 'hook' && subcommand === 'event') {
  // Same fast path; the activity recorder imports no CLI framework or database driver.
  try {
    const { runHookEvent, parseHookEventArgs } = await import('../dist/commands/hook-event.js');
    const { dir, cli } = parseHookEventArgs(rest);
    await runHookEvent(dir, cli);
  } catch {
    // Recording is best effort and silent.
  }
  process.exitCode = 0;
} else {
  const { run } = await import('../dist/index.js');
  run().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

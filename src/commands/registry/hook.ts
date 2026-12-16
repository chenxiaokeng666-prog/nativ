// Records for the hook entry points.
import { record, type Fn } from './plan.js';
import type { CommandRecord, OptionSpec } from './types.js';

type Opts = Record<string, any>;

const HOOK_CLI: OptionSpec = {
  flags: '--cli <name>',
  help: 'Calling CLI: claude, gemini, codex, antigravity, cursor or opencode (default: detect from the payload)',
};

const hookMod = () => import('../hook.js');

export const HOOK_RECORDS: CommandRecord[] = [
  record({
    id: 'hook.check', path: ['hook', 'check'], usage: 'check [targetDir]',
    description: 'PreToolUse hook: read the tool call from stdin and warn or deny writes outside '
      + 'the active task scope',
    options: [HOOK_CLI],
    load: async () => {
      const { runHookCheck } = await hookMod();
      return (dir, o) => runHookCheck(dir as string, { cli: (o as Opts).cli });
    },
  }),
  record({
    id: 'hook.context', path: ['hook', 'context'], usage: 'context [targetDir]',
    description: 'SessionStart hook: print a short orientation for a new CLI session',
    options: [HOOK_CLI],
    load: async () => {
      const { readHookPayload } = await hookMod();
      const { runSessionContext } = await import('../../core/setup-assets.js');
      return async (dir, o) => {
        const payload = await readHookPayload();
        runSessionContext(dir as string, undefined, { dialect: (o as Opts).cli, payload });
      };
    },
  }),
  record({
    id: 'hook.event', path: ['hook', 'event'], usage: 'event [targetDir]',
    description: 'Hook entry: record one activity event from the payload on stdin',
    options: [HOOK_CLI],
    load: async () => {
      const { runHookEvent } = await import('../hook-event.js');
      return (dir, o) => runHookEvent(dir as string, (o as Opts).cli);
    },
  }),
  record({
    id: 'hook.inbox', path: ['hook', 'inbox'], usage: 'inbox [targetDir]',
    description: 'Hook entry: print pending owner messages in the calling CLI context format',
    options: [HOOK_CLI],
    load: async () => {
      const { runHookInboxCommand } = await import('../hook-inbox.js');
      return async (dir, o) => {
        await runHookInboxCommand(dir as string | undefined, (o as Opts).cli);
      };
    },
  }),
  record({
    id: 'hook.stop', path: ['hook', 'stop'], usage: 'stop [targetDir]',
    description: 'Hook entry: send an agent back once when it stops with nativ work still open (Claude Code)',
    options: [HOOK_CLI],
    load: async () => {
      const { runHookStop } = await import('../hook-stop.js');
      return async (dir, o) => {
        await runHookStop(dir as string | undefined, (o as Opts).cli);
      };
    },
  }),
  record({
    id: 'hook.selftest', path: ['hook', 'selftest'], usage: 'selftest',
    description: 'Feed each hook a sample payload in one CLI dialect and report allow, deny and record',
    options: [
      { flags: '--cli <name>', help: 'Dialect to test: claude, gemini, codex, antigravity, cursor or opencode' },
      { flags: '--bin <path>', help: 'nativ entry file to test (default: this install), e.g. bin/nativ.mjs' },
      { flags: '--json', help: 'Output the results as JSON' },
    ],
    load: async () => {
      const { runSelftestCommand } = await import('../hook-selftest.js');
      return (o) => runSelftestCommand(o as Opts);
    },
  }),
  record({
    id: 'hook.status', path: ['hook', 'status'], usage: 'status [targetDir]',
    description: 'Show the enforcement mode, role and active task scope',
    options: [{ flags: '--json', help: 'Output status as JSON' }, HOOK_CLI],
    load: async () => {
      const { runHookStatus } = await hookMod();
      return (dir, o) => runHookStatus(dir as string, { json: (o as Opts).json });
    },
  }),
];

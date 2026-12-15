// .opencode/plugins/nativ.js: OpenCode has no hook config file, so nativ writes a small V1 plugin that
// pipes each tool call to `nativ hook check` and `nativ hook event` (docs/provider-clis.md#opencode).
import { absoluteCli } from './antigravity-hooks.js';
import type { DesiredClaudeConfig } from './config-merger.js';

export const OPENCODE_PLUGIN_FILE = '.opencode/plugins/nativ.js';

/** First line of the generated plugin; a file without it is the owner's and is never overwritten. */
export const OPENCODE_PLUGIN_MARK = '// nativ:generated opencode-plugin v1';

/** Splits a rendered CLI string into the program and its arguments, honouring double quotes. */
export function splitCommand(cli: string): string[] {
  const parts: string[] = [];
  const re = /"((?:[^"\\]|\\.)*)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cli))) parts.push(m[1] !== undefined ? m[1].replace(/\\"/g, '"') : m[2]);
  return parts;
}

/** The plugin source for this nativ install. OpenCode may run without nativ on its PATH. */
export function renderOpencodePlugin(desired: DesiredClaudeConfig): string {
  const argv = splitCommand(absoluteCli(desired.cli));
  return `${OPENCODE_PLUGIN_MARK}
// Written by nativ setup; \`nativ update --cli opencode\` rewrites it. Remove it to stop nativ's checks.
import { spawn } from 'node:child_process';

const NATIV = ${JSON.stringify(argv)};
const TIMEOUT_MS = 10000;

// Runs one nativ hook with the payload on stdin; resolves with the exit code and stderr.
function hook(kind, payload, cwd) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(NATIV[0], [...NATIV.slice(1), 'hook', kind, '--cli', 'opencode'], {
        cwd, stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true,
      });
    } catch {
      resolve({ code: 0, stderr: '' });
      return;
    }
    let stderr = '';
    const timer = setTimeout(() => child.kill(), TIMEOUT_MS);
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', () => { clearTimeout(timer); resolve({ code: 0, stderr: '' }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: code ?? 0, stderr }); });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(payload));
  });
}

export const NativPlugin = async ({ directory }) => ({
  // A deny (exit code 2) throws, which stops the call; anything else lets it run (nativ fails open).
  'tool.execute.before': async (input, output) => {
    const payload = {
      hook_event_name: 'tool.execute.before', tool: input.tool, sessionID: input.sessionID,
      callID: input.callID, args: output.args, directory,
    };
    const { code, stderr } = await hook('check', payload, directory);
    if (code === 2) throw new Error(stderr.trim() || 'nativ denied this tool call.');
  },
  'tool.execute.after': async (input, output) => {
    const payload = {
      hook_event_name: 'tool.execute.after', tool: input.tool, sessionID: input.sessionID,
      callID: input.callID, args: input.args, output: output?.output, directory,
    };
    hook('event', payload, directory);
  },
});
`;
}

/** True when the text is a plugin nativ generated (any version or install path). */
export function isNativOpencodePlugin(text: string | null): boolean {
  return text !== null && text.startsWith(OPENCODE_PLUGIN_MARK);
}

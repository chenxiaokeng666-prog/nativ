import fs from 'node:fs';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { agentEnv } from '../runner/agent-env.js';
import type { SpawnRequest, SpawnResult } from './types.js';

/** Finds an executable on PATH without a shell; on Windows tries the PATHEXT extensions. */
export function findOnPath(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: string = process.platform,
): string | null {
  const win = platform === 'win32';
  const dirs = String(env.PATH ?? env.Path ?? '').split(win ? ';' : ':').filter(Boolean);
  const exts = win ? ['', ...String(env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';')] : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const file = path.join(dir, name + ext);
      if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
    }
  }
  return null;
}

const NOT_FOUND: SpawnResult = { code: null, stdout: '', stderr: '', timedOut: false, notFound: true };

// cmd.exe /c leaves its child running after a plain kill, so Windows kills the whole tree.
function stopChild(child: ChildProcess): void {
  if (process.platform !== 'win32' || child.pid === undefined) {
    child.kill();
    return;
  }
  const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
    windowsHide: true, stdio: 'ignore',
  });
  killer.on('error', () => child.kill());
}

/** Runs a CLI without a shell, except cmd.exe /c for .cmd and .bat launchers on Windows. */
export function defaultSpawn(command: string, args: string[], request: SpawnRequest): Promise<SpawnResult> {
  const found = findOnPath(command, request.env);
  if (!found) return Promise.resolve(NOT_FOUND);
  const script = /\.(cmd|bat)$/i.test(found);
  const file = script ? 'cmd.exe' : found;
  const argv = script ? ['/c', found, ...args] : args;
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;
    const finish = (result: SpawnResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      request.signal?.removeEventListener('abort', onAbort);
      resolve(result);
    };
    const onAbort = () => stopChild(child);
    // The prompt travels over stdin, so arguments are passed verbatim and never re-quoted.
    const child = spawn(file, argv, {
      cwd: request.cwd, env: agentEnv(request.env), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, request.timeoutMs);
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
    child.on('error', (err: NodeJS.ErrnoException) =>
      finish({ code: null, stdout, stderr: err.message, timedOut: false, notFound: err.code === 'ENOENT' }),
    );
    child.on('close', (code) => finish({ code, stdout, stderr, timedOut }));
    child.stdin.on('error', () => undefined);
    child.stdin.end(request.input);
    if (request.signal?.aborted) onAbort();
    else request.signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// Preload: credential store programs never start and answer "not found".
// It adds itself to NODE_OPTIONS so child node processes are blocked too.
import { createRequire, syncBuiltinESMExports } from 'node:module';

const require = createRequire(import.meta.url);
const childProcess = require('node:child_process');
const selfUrl = import.meta.url;

export function isStoreProgram(cmd, args) {
  const name = String(cmd);
  if (name === '/usr/bin/security' || name === 'secret-tool') return true;
  const isPowerShell = /(^|[\\/])powershell(\.exe)?$/i.test(name);
  return isPowerShell && Array.isArray(args) && args.includes('-EncodedCommand');
}

// Windows lookups expect NOTFOUND on stdout; the others expect status 1.
export function notFoundResult(cmd) {
  const stdout = /powershell/i.test(String(cmd)) ? 'NOTFOUND\n' : '';
  return { status: 1, stdout, stderr: '', pid: 0, output: [null, stdout, ''], signal: null };
}

export function withBlockInOptions(options) {
  const current = options || '';
  if (current.includes(selfUrl)) return current;
  return `${current} --import ${selfUrl}`.trim();
}

function install() {
  const realSpawnSync = childProcess.spawnSync;
  childProcess.spawnSync = function blockedSpawnSync(cmd, args, ...rest) {
    if (isStoreProgram(cmd, args)) return notFoundResult(cmd);
    return realSpawnSync(cmd, args, ...rest);
  };
  syncBuiltinESMExports();
  process.env.NODE_OPTIONS = withBlockInOptions(process.env.NODE_OPTIONS);
}

const INSTALLED = Symbol.for('nativ.block-credential-store');
if (!globalThis[INSTALLED]) {
  globalThis[INSTALLED] = true;
  install();
}

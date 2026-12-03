// Answers for an empty credential store and fails a suite that starts a store program.
// Import this first so the guard is in place before any key lookup.
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { clearCredentialMemo, readApiKey } from '../../dist/core/credential-store.js';

const require = createRequire(import.meta.url);
const childProcess = require('node:child_process');
const realSpawnSync = childProcess.spawnSync;
const PROVIDERS = ['claude-api', 'openai-api', 'gemini-api'];
const NOT_FOUND = { status: 1, stdout: '', stderr: '' };

const storeCalls = [];

function isStoreProgram(cmd, args) {
  const name = String(cmd);
  if (name === '/usr/bin/security' || name === 'secret-tool') return true;
  const isPowerShell = /(^|[\\/])powershell(\.exe)?$/i.test(name);
  return isPowerShell && Array.isArray(args) && args.includes('-EncodedCommand');
}

function guardedSpawnSync(cmd, args, ...rest) {
  if (!isStoreProgram(cmd, args)) return realSpawnSync(cmd, args, ...rest);
  storeCalls.push(String(cmd));
  const stdout = /powershell/i.test(String(cmd)) ? 'NOTFOUND\n' : '';
  return { status: 1, stdout, stderr: '', pid: 0, output: [null, stdout, ''], signal: null };
}

childProcess.spawnSync = guardedSpawnSync;
syncBuiltinESMExports();

const fakeStore = { platform: 'linux', spawn: () => ({ ...NOT_FOUND }) };

// Store a known-absent answer for each API provider so no lookup starts a program.
export function primeEmptyCredentialStore() {
  for (const provider of PROVIDERS) readApiKey(provider, fakeStore);
}

export function clearAndPrimeCredentialStore() {
  clearCredentialMemo();
  primeEmptyCredentialStore();
}

export function storeProgramCalls() {
  return storeCalls.length;
}

export function resetStoreProgramCalls() {
  storeCalls.length = 0;
}

// Call at the end of a suite; exits non-zero if a store program was started.
export function assertNoStoreProgramStarted(label) {
  if (storeCalls.length === 0) return;
  console.error(`${label}: ${storeCalls.length} credential store program(s) were started`);
  process.exit(1);
}

primeEmptyCredentialStore();

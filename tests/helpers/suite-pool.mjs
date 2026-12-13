// Bounded parallel pool and buffered suite spawning for the test runner.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

// Start at most `size` runs at once; results come back in input order.
export async function runPool(items, { size, run }) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next;
      next += 1;
      results[i] = await run(items[i], i);
    }
  }
  const count = Math.min(Math.max(1, size), items.length);
  await Promise.all(Array.from({ length: count }, worker));
  return results;
}

// Spawn one suite without a shell and buffer its whole output.
export function runSuite(suite, { cwd, env }) {
  // Each suite gets its own nativ home so none touches the real one.
  const home = mkdtempSync(path.join(tmpdir(), 'nativ-suite-home-'));
  return new Promise((resolve) => {
    const t0 = performance.now();
    const chunks = [];
    const finish = (code, extra = '') => {
      rmSync(home, { recursive: true, force: true });
      const ms = Math.round(performance.now() - t0);
      const output = Buffer.concat(chunks).toString('utf8') + extra;
      resolve({ name: suite.name, code, ms, output });
    };
    const childEnv = { ...env, NATIV_HOME: home };
    const stdio = ['ignore', 'pipe', 'pipe'];
    const child = spawn(suite.cmd, suite.args, { cwd, env: childEnv, stdio });
    child.stdout.on('data', (c) => chunks.push(c));
    child.stderr.on('data', (c) => chunks.push(c));
    child.on('error', (err) => finish(null, `Could not start ${suite.name}: ${err.message}\n`));
    child.on('close', (code) => finish(code));
  });
}

// Print a finished suite whole: one header line, then its output.
export function printResult(r, write = (s) => process.stdout.write(s)) {
  const state = r.code === 0 ? 'ok' : 'FAILED';
  write(`--- ${r.name} (${r.ms} ms, ${state})\n${r.output}`);
  if (r.output && !r.output.endsWith('\n')) write('\n');
}

// Phase 1: parallel suites in the pool. Phase 2: solo suites one at a time.
export async function runPhases(suites, { size, solo, run, onDone }) {
  const isSolo = (s) => solo.includes(s.name);
  const done = async (s) => {
    const r = await run(s);
    if (onDone) onDone(r);
    return r;
  };
  const first = await runPool(suites.filter((s) => !isSolo(s)), { size, run: done });
  const second = await runPool(suites.filter(isSolo), { size: 1, run: done });
  return [...first, ...second];
}

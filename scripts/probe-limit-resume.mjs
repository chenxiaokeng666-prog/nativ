#!/usr/bin/env node
// Probes headless claude: session id location (L2), resume after kill (L1),
// and the shape of a limit result line (L3). Use --dry-run to skip claude.
import { spawn } from 'node:child_process';
import { mkdtempSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const fromLog = args.includes('--from-log') ? args[args.indexOf('--from-log') + 1] : undefined;
const LIMIT = /usage limit|rate.?limit|limit reached|too many requests|overloaded|quota/i;

const SAMPLE_INIT = '{"type":"system","subtype":"init","session_id":"abc-123"}';
const SAMPLE_LIMIT = '{"type":"result","is_error":true,"result":"limit reached|1760000000"}';

export function parseLines(text) {
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      out.push({ unparsed: true });
    }
  }
  return out;
}

export function findSessionId(events) {
  const init = events.find((e) => e.type === 'system' && e.subtype === 'init');
  return init?.session_id;
}

function shapeOf(value) {
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, typeof v]));
}

export function describeResult(events) {
  const result = events.find((e) => e.type === 'result');
  if (!result) return { found: false };
  const text = JSON.stringify(result);
  return {
    found: true,
    keys: shapeOf(result),
    matchesLimitPattern: LIMIT.test(text),
    hasEpoch: /\d{10}/.test(text),
    hasResetKey: Object.keys(result).some((k) => /reset|retry/i.test(k)),
  };
}

function runClaude(cwd, argv, killAfterInit) {
  return new Promise((resolve) => {
    const child = spawn('claude', argv, { cwd, shell: process.platform === 'win32' });
    let buf = '';
    child.stdout.on('data', (d) => {
      buf += d;
      if (killAfterInit && /"type":"result"/.test(buf)) child.kill();
    });
    child.on('close', () => resolve(buf));
  });
}

async function realProbe() {
  const dir = mkdtempSync(join(tmpdir(), 'probe-limit-'));
  const base = ['-p', '--output-format', 'stream-json', '--verbose'];
  const one = 'Create a file named one.txt containing the word one. Reply done.';
  const first = parseLines(await runClaude(dir, [...base, JSON.stringify(one)], true));
  const id = findSessionId(first);
  console.log('L2 session id key found:', Boolean(id), 'in system/init session_id');
  console.log('L3 normal result shape:', JSON.stringify(describeResult(first)));
  if (!id) return;
  const two = 'Create a file named two.txt containing the word two. Reply done.';
  await runClaude(dir, [...base, '--resume', id, JSON.stringify(two)], false);
  console.log('L1 resume continued:', existsSync(join(dir, 'two.txt')));
}

function dry() {
  const events = parseLines(`${SAMPLE_INIT}\n${SAMPLE_LIMIT}`);
  console.log('dry-run: would create a temp folder and run claude -p twice (kill, then --resume)');
  console.log('session id:', findSessionId(events));
  console.log('limit result:', JSON.stringify(describeResult(events)));
}

if (dryRun) dry();
else if (fromLog) console.log(JSON.stringify(describeResult(parseLines(readFileSync(fromLog, 'utf8')))));
else await realProbe();

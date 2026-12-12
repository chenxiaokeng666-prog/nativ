import assert from 'node:assert/strict';
import fs from 'node:fs';
import { trendText } from '../src/commands/scorecard.ts';
import { benchRunOptions } from '../src/commands/bench.ts';

console.log('--- Bench effort and scorecard trend wiring ---');

const few = { recent: { tasks: 1 }, previous: { tasks: 0 }, delta: null, fewTasks: true };
assert.match(trendText(few), /too few tasks/);
const up = { recent: { tasks: 5 }, previous: { tasks: 5 }, delta: 20, fewTasks: false };
assert.match(trendText(up), /\+20/);
const down = { ...up, delta: -10 };
assert.match(trendText(down), /-10/);

const opts = benchRunOptions(process.cwd(), { json: true });
assert.equal(opts.root, process.cwd());
assert.ok('effort' in opts);
assert.equal(opts.json, true);

const src = fs.readFileSync(new URL('../src/commands/scorecard.ts', import.meta.url), 'utf8');
const run = src.slice(src.indexOf('export function runScorecard'));
assert.match(run, /^\s*const trend = trendLines\(root, result\.scorecard\)/m);
const bench = fs.readFileSync(new URL('../src/commands/bench.ts', import.meta.url), 'utf8');
assert.match(bench, /runAndSaveBenchmarks\(targetDir, benchRunOptions\(/);

console.log('✓ bench effort and trend wiring');

import assert from 'node:assert/strict';
import { page, events } from './fixtures/studio-surfaces/transcript.mjs';
import { transcriptCss } from '../src/server/studio-ui/pages/transcript/styles.ts';

// Run with `npx tsx tests/test-studio-canvas-transcript.mjs`.
console.log('--- Studio Transcript equals the canvas (Bento-Transcript) ---');

const live = [{ runId: 'run-1', taskId: 'task-241', status: 'running', startedAt: '2026-10-04T15:02:00Z' }];
const text = (s) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const ready = await page({ runs: live, events });

// Breadcrumb, title and the facts
assert.ok(text(ready).includes('Agents / Worker · task-241'));
assert.ok(ready.includes('Full transcript'));
assert.ok(text(ready).includes('Provider claude-cli'));
assert.ok(text(ready).includes('Model · effort sonnet-5-5 · med'));
assert.ok(text(ready).includes('Steps 7 · live'));
assert.ok(text(ready).includes('Files changed 1 +1 −1'));
assert.ok(text(ready).includes('Check Passed · try 1'));
console.log('ok head and facts');

// Pause says it pauses every agent; Download stays
assert.match(ready, /title="Pauses all agents after their current step"/);
assert.ok(ready.includes('Download'));
console.log('ok pause wording');

// Every kind has the canvas look; only agent text, output, diffs and paths carry data-raw
const d = new Date('2026-10-04T15:02:00Z');
const hhmm = [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
assert.ok(ready.includes(`Brief nativ gave the agent · ${hhmm}`));
assert.ok(ready.includes('sent from Studio, delivered at step 6'));
assert.match(ready, /class="dl add" data-raw/);
assert.match(ready, /class="dl del" data-raw/);
assert.ok(ready.includes('<details class="ui-fold">'));
assert.ok(ready.includes('Working… new steps appear here as they happen'));
assert.ok(!/data-raw[^>]*>[^<]*Brief nativ/.test(ready));
console.log('ok rows');

// Pills come from the shared control
assert.ok(ready.includes('class="ui-pills"'));
for (const word of ['Everything', 'Messages', 'Tool calls', 'File changes']) assert.ok(ready.includes(word));
console.log('ok pills');

// No run, and a failed load
assert.ok(text(await page({})).includes('No agent has run yet. Run queue to start.'));
const older = { runId: 'run-0', taskId: 'task-1', status: 'done', startedAt: '2026-10-04T14:00:00Z' };
const newer = { runId: 'run-2', taskId: 'task-2', status: 'done', startedAt: '2026-10-04T16:00:00Z' };
assert.ok(text(await page({ runs: [older, newer], events })).includes('Agents / Worker · task-2'), 'newest run');
assert.ok(text(await page({ runs: [newer, ...live], events })).includes('Worker · task-241'), 'live beats newer');
assert.ok(!(await page({ runs: live, events })).includes('All runs'), 'no run list');
const failed = await page({ runs: live, fail: true });
assert.ok(failed.includes('Server unreachable') && failed.includes('role="alert"'));
console.log('ok empty and error');

// Canvas values
assert.match(transcriptCss, /\.fact \{[^}]*border-radius: 12px; padding: 12px/);
assert.match(transcriptCss, /\.tool \{[^}]*margin-left: 44px[^}]*border-radius: 10px/);
assert.match(transcriptCss, /\.av \{[^}]*width: 32px; height: 32px[^}]*border-radius: 8px/);
console.log('PASS');

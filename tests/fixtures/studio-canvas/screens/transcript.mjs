// Answers for the transcript screen: the canvas run of task-241, as version 2 events.
import { baseAnswers } from '../base.mjs';

const base = baseAnswers();
const at = (hhmm) => `2026-10-04T${hhmm}:00.000Z`;
const ev = (seq, step, time, kind, rest) => ({ v: 2, seq, at: at(time), step, kind, ...rest });
const diff = [
  "  import { renderLane } from '../../shell/markup-panels.js';",
  '- const lanes = agents.map(a => `<div class="lane">${a.name}</div>`);',
  '+ const lanes = agents.map(renderLane);',
  '+ const usage = renderUsageRing(window);',
  '+ return grid([lanes, usage]);'
].join('\n');

const events = [
  ev(1, 0, '15:02', 'brief', { engine: 'claude-cli', model: 'sonnet-5-5', effort: 'medium',
    text: 'Build the Mission Control page. Target files: pages/mission/index.ts, pages/mission/view.ts. '
      + 'Reuse the shared lane renderer. Check: npm test -- mission.' }),
  ev(2, 1, '15:02', 'say', { text: 'I’ll read the shared panel renderers first so the page composes '
    + 'them instead of copying markup.' }),
  ev(3, 2, '15:03', 'tool', { tool: 'Read', target: 'shell/markup-panels.ts', result: '212 lines', ok: true }),
  ev(4, 3, '15:05', 'edit', { path: 'pages/mission/view.ts', added: 3, removed: 1, diff }),
  ev(5, 6, '15:09', 'owner', { text: 'Keep the usage ring under 120px so it fits the tile.', deliveredStep: 6 }),
  ev(6, 6, '15:10', 'say', { text: 'Understood. Setting the ring to 112px, then running the check.' }),
  ev(7, 7, '15:11', 'check', { command: 'npm test -- mission', attempt: 1, pass: true, summary: '14 tests',
    raw: '' })
];

export default {
  '/api/pipeline/transcripts/lane': { ok: true, id: 'run-241', events },
  '/api/pipeline/tasks/runs': base['/api/pipeline/tasks/runs']
};

// Answers for the review screen: the canvas sample, 2 lessons, 2 plan changes and 2 escalations.
import { baseAnswers } from '../base.mjs';

const base = baseAnswers();
const [first] = base['/api/pipeline/escalations'].escalations;
const drop = { ...first, reason: 'Remove the old sessions column. Saved logins from before today would be lost.' };
const credential = { id: 'esc-2', taskId: 'task-240', status: 'pending_review', type: 'missing_credential',
  timestamp: first.timestamp, reason: 'Worker on task-240 needs an OpenAI sign-in to use gpt-5.' };

export default {
  '/api/pipeline/escalations': { ok: true, escalations: [drop, credential] },
  '/api/pipeline/learnings': { ok: true, learnings: base['/api/pipeline/learnings'].learnings.slice(0, 2) },
  // The canvas has no code group: an empty ranking keeps it hidden.
  '/api/pipeline/risk': {
    version: 1, ids: [], base: null, tasks: [], summary: { high: 0, medium: 0, low: 0 }, files: [], note: null,
    generatedAt: '2026-09-30T12:00:00.000Z',
  }
};

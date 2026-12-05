// Answers for the review screen: the canvas sample, 2 lessons, 2 plan changes and 2 escalations.
import { baseAnswers } from '../base.mjs';

const base = baseAnswers();
const [first] = base['/api/pipeline/escalations'].escalations;
const drop = { ...first, reason: 'Remove the old sessions column. Saved logins from before today would be lost.' };
const credential = { id: 'esc-2', taskId: 'task-240', status: 'pending_review', type: 'missing_credential',
  timestamp: first.timestamp, reason: 'Worker on task-240 needs an OpenAI sign-in to use gpt-5.' };

export default {
  '/api/pipeline/escalations': { ok: true, escalations: [drop, credential] },
  '/api/pipeline/learnings': { ok: true, learnings: base['/api/pipeline/learnings'].learnings.slice(0, 2) }
};

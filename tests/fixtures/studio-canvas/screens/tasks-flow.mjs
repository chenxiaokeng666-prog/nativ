// Answers for the Flow tab: the tasks answers, with the canvas's own links and short titles.
import tasks from './tasks.mjs';

const SHORT = {
  'task-238': 'Usage share', 'task-239': 'Owner pause', 'task-240': 'Shared renderers',
  'task-242': 'Document it', 'task-243': 'Full regression'
};
const WAITS_ON = { 'task-241': ['task-238', 'task-239', 'task-240'] };

const shaped = (t) => ({ ...t, title: SHORT[t.id] || t.title,
  dependencies: WAITS_ON[t.id] || t.dependencies });
const source = tasks['/api/pipeline/tasks'];
const milestones = source.milestones.map((m) => ({ ...m, tasks: m.tasks.map(shaped) }));

export default {
  ...tasks,
  '/api/pipeline/tasks': { ...source, milestones }
};

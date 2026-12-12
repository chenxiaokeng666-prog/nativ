import assert from 'node:assert/strict';
import { lessonBaseline } from '../src/modules/insights/index.ts';

const t = (role, files, finishedAt, firstTry) => ({ role, files, finishedAt, firstTry });
const tasks = [
  t('backend', ['src/core/a.ts'], '2026-01-01T00:00:00Z', true),
  t('backend', ['src/core/b.ts'], '2026-01-02T00:00:00Z', false),
  t('backend', ['src/core/c.ts'], '2026-01-03T00:00:00Z', null),
  t('backend', ['src/core/d.ts'], '2026-03-01T00:00:00Z', false),
  t('backend', ['src/cli/x.ts'], '2026-01-01T00:00:00Z', false),
  t('frontend', ['src/core/e.ts'], '2026-01-01T00:00:00Z', false),
];
const q = { role: 'backend', files: ['src/core/z.ts'], before: '2026-02-01T00:00:00Z' };

assert.equal(lessonBaseline(tasks, q), 0.5);
assert.equal(lessonBaseline(tasks, { ...q, role: 'qa' }), 0);
assert.equal(lessonBaseline([], q), 0);
console.log('lesson baseline ok');

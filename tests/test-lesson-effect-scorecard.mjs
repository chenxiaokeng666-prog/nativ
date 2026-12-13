import assert from 'node:assert/strict';
import { lessonEffectRows, renderLessonEffect } from '../src/core/scorecard/lesson-effect.ts';

const eff = (deliveries, w, b) => ({ deliveries, firstTryWith: w, firstTryBaseline: b });
const lessons = [
  { id: 'learn-1', insight: 'Use x', status: 'approved', effect: eff(4, 0.75, 0.5) },
  { id: 'learn-2', insight: 'Idle', status: 'approved', effect: eff(0, 0, 0.5) },
  { id: 'learn-3', insight: 'None', status: 'approved' },
];
const rows = lessonEffectRows(lessons);
assert.equal(rows.length, 1);
assert.equal(rows[0].firstTryRate, 0.75);
assert.match(renderLessonEffect(rows), /learn-1: first try 75% vs 50% before \(4 tasks\)/);
assert.match(renderLessonEffect([]), /No lesson has been delivered/);
console.log('ok');

// Learn use case: propose a lesson for later workers. It never approves one.
import path from 'node:path';
import { resolveMainRoot } from '../modules/state/index.js';
import { proposeLearning } from '../modules/learning/index.js';
import type { Learning } from '../modules/learning/index.js';
import { refused, type Refused } from './task-shared.js';

export interface LessonInput {
  dir?: string;
  insight: string;
  details?: string;
  role?: string;
  files?: string[];
  taskId?: string;
  proposedBy?: string;
}

export type LessonResult = { ok: true; learning: Learning } | Refused;

export function proposeLesson(input: LessonInput): LessonResult {
  const root = resolveMainRoot(path.resolve(input.dir || process.cwd()));
  try {
    const { dir, ...fields } = input;
    return { ok: true, learning: proposeLearning(root, fields) };
  } catch (err: any) {
    return refused('invalid', err.message);
  }
}

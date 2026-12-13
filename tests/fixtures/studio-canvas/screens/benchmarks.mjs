// Answers for the benchmarks screen: the canvas trend of seven milestones and its advice sentence.
import { baseAnswers } from '../base.mjs';

const base = baseAnswers();
const rates = [0.25, 0.32, 0.4, 0.5, 0.58, 0.72, 0.8];
const trend = rates.map((rate, i) => ({ milestoneId: `m${24 + i}`, rate }));
const suggestion = "Haiku passed 5 of 5 simple tasks at a fraction of Sonnet's cost. "
  + 'Routing simple tasks to haiku would save about $18.40 a milestone.';

export default {
  '/api/pipeline/benchmarks/summary': (url) => ({ ...base['/api/pipeline/benchmarks/summary'](url), trend, suggestion })
};

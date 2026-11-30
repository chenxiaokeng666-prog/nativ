import assert from 'node:assert/strict';
import { resolveModelTier } from '../dist/core/prices.js';

const expected = {
  'claude-fable-5-1': 3, 'claude-opus-5-5': 3, 'claude-opus-4-6-thinking': 3,
  'claude-sonnet-5-5': 2, 'claude-sonnet-4-6': 2, 'claude-haiku-5-5': 1,
  'claude-opus-9-9': 3, 'gpt-6-luna': 3, 'gpt-5.6-terra': 2, 'gpt-5.6-luna': 1,
  'gpt-oss-120b': null, 'gemini-4-argon': 3, 'gemini-4-carbon': 3,
  'gemini-4-hydrogen': 2, 'gemini-4-neon': 2, 'gemini-3.1-pro-preview': 2,
  'gemini-3.8-flash': 1, 'gemini-3.5-flash-lite': 0, 'gemini-flash-latest': 1,
  'gemini-pro-latest': 2, 'gemini-4-hydrogen-high': 2, 'gemini-3.8-flash-medium': 1,
  'mystery-model': null,
};
for (const [id, tier] of Object.entries(expected)) {
  assert.equal(resolveModelTier(id), tier, id);
}
console.log('model tiers ok');

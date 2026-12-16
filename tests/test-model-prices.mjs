import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findModelPricing, loadModelPrices } from '../dist/core/prices.js';
import { priceUsageUsd, isPricedModel } from '../dist/core/telemetry.js';

const usage = { inputTokens: 1_000_000, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0 };

assert.equal(priceUsageUsd('claude-sonnet-5', usage), 2, 'known model is priced');
assert.equal(priceUsageUsd('claude-sonnet-5-20260101', usage), 2, 'dated variant uses its prefix');
assert.equal(priceUsageUsd('mystery-model', usage), null, 'unknown model costs null, never 0');
assert.equal(findModelPricing('mystery-model'), null);
assert.equal(isPricedModel('mystery-model'), false);

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf-8'));
assert.ok(pkg.files.includes('data'), 'data/ ships in the package');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prices-'));
try {
  fs.mkdirSync(path.join(root, '.ai'));
  fs.mkdirSync(path.join(root, '.nativ'));
  const override = { models: { 'claude-sonnet-5': { family: 'claude', inputPerM: 9, outputPerM: 9,
    cacheWritePerM: 9, cacheReadPerM: 9, tier: 2 }, 'my-model': { family: 'x', inputPerM: 1,
    outputPerM: 1, cacheWritePerM: 1, cacheReadPerM: 1, tier: null } } };
  fs.writeFileSync(path.join(root, '.nativ', 'model-prices.json'), JSON.stringify(override));
  assert.equal(findModelPricing('claude-sonnet-5', root).inputPerM, 9, 'override replaces a price');
  assert.ok(findModelPricing('my-model', root), 'override adds a model');
  assert.ok(loadModelPrices(root)['claude-opus-5'], 'shipped rows remain');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
console.log('test-model-prices passed');

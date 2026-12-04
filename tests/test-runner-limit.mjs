import assert from 'node:assert/strict';
import { detectLimit, probeWaitMs } from '../dist/runner/limit.js';
import { formatClaudeStreamLine } from '../dist/runner/cli-config.js';

const now = 1_700_000_000_000;
const epoch = now / 1000 + 3600;
const withEpoch = detectLimit({ resultIsError: true, text: `Claude usage limit reached|${epoch}` }, now);
assert.deepEqual(withEpoch, { limited: true, resumeAt: epoch * 1000 });
assert.deepEqual(detectLimit({ text: 'Claude usage limit reached' }, now), { limited: true, resumeAt: null });
assert.deepEqual(detectLimit({ resultIsError: true, apiErrorStatus: 429 }, now), { limited: true, resumeAt: null });
assert.deepEqual(detectLimit({ stderr: 'Too many requests' }, now), { limited: true, resumeAt: null });
assert.deepEqual(detectLimit({ resultIsError: true, text: 'tests failed' }, now), { limited: false });

const min = 60_000;
const waits = [0, 1, 2, 3, 4, 9].map((n) => probeWaitMs(n));
assert.deepEqual(waits, [20 * min, 40 * min, 80 * min, 160 * min, 240 * min, 240 * min]);

const init = formatClaudeStreamLine('{"type":"system","subtype":"init","session_id":"abc-1","model":"m"}');
assert.equal(init.sessionId, 'abc-1');
const res = formatClaudeStreamLine('{"type":"result","is_error":true,"api_error_status":429,"result":"limit"}');
assert.equal(res.result.isError, true);
assert.equal(res.result.apiErrorStatus, 429);
console.log('runner limit tests passed');

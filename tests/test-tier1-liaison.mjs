import {
  assertNoStoreProgramStarted,
  storeProgramCalls,
  resetStoreProgramCalls,
  primeEmptyCredentialStore,
  clearAndPrimeCredentialStore,
} from './helpers/empty-credential-store.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  resolveGeminiApiKey,
  hasGeminiApiKey,
  evaluateEscalation,
  redactSecrets,
  Tier1Liaison,
} from '../dist/core/tier1-liaison.js';
import { resolveProviderKey } from '../dist/providers/anthropic-key.js';
import { clearCredentialMemo, readApiKey } from '../dist/core/credential-store.js';

console.log('--- Starting Tier 1 AI Strategist (provider chain) Liaison Tests ---');

// Evaluations fall back to process.env for keys and to the local Claude login; keep them offline so results are
// deterministic. NATIV_PROVIDER_CHILD marks this process as a provider child, which switches claude-cli off, so a
// test that forgets to inject a fake can never spawn a real Claude or spend subscription usage.
delete process.env.GEMINI_API_KEY;
delete process.env.GOOGLE_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
process.env.NATIV_PROVIDER_CHILD = '1';

// Guard self-check: an unprimed lookup is recorded and blocked, then the record is reset.
clearCredentialMemo();
resetStoreProgramCalls();
assert.equal(readApiKey('claude-api'), null, 'a blocked store program reads as not found');
assert.ok(storeProgramCalls() >= 1, 'the guard records an unprimed store lookup');
resetStoreProgramCalls();
clearCredentialMemo();
primeEmptyCredentialStore();

function createFixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-tier1-test-'));
  const aiDir = path.join(dir, '.ai');
  fs.mkdirSync(aiDir, { recursive: true });

  fs.writeFileSync(path.join(aiDir, 'context.md'), '# Context\n', 'utf8');
  fs.writeFileSync(path.join(aiDir, 'db_schema.json'), JSON.stringify({ tables: [] }), 'utf8');
  fs.writeFileSync(path.join(aiDir, 'api_contracts.json'), JSON.stringify({ endpoints: [] }), 'utf8');
  fs.writeFileSync(path.join(aiDir, 'master_plan.json'), JSON.stringify({ version: '1.0.0', milestones: [] }), 'utf8');

  return dir;
}

// A fake credential store (linux secret-tool shape): never touches the real OS store.
function fakeStore(value) {
  const spawn = () => (value === null
    ? { status: 1, stdout: '', stderr: '' }
    : { status: 0, stdout: value, stderr: '' });
  return { spawn, platform: 'linux' };
}

// Test 1: the key comes from NATIV_GEMINI_API_KEY (trimmed) or the store; .env is not read
{
  const dir = createFixture();
  fs.writeFileSync(path.join(dir, '.env'), 'GEMINI_API_KEY="test-mock-generic-key"\n', 'utf8');
  clearCredentialMemo();
  const env = { NATIV_GEMINI_API_KEY: '  test-mock-nativ-key ' };
  assert.equal(resolveProviderKey('gemini-api', { credentials: fakeStore(null) }, env), 'test-mock-nativ-key', 'NATIV_GEMINI_API_KEY is used, trimmed');
  clearCredentialMemo();
  assert.equal(resolveProviderKey('gemini-api', { credentials: fakeStore('test-mock-store-key\n') }, {}), 'test-mock-store-key', 'the fake store key is used, trimmed');
  clearAndPrimeCredentialStore();
  assert.equal(resolveProviderKey('gemini-api', { credentials: fakeStore(null) }, {}), null, 'no nativ key, no value, even with a generic key in .env');
  // The public resolvers read process.env; the NATIV_ variable wins before any store is consulted.
  process.env.NATIV_GEMINI_API_KEY = ' test-mock-nativ-key ';
  assert.equal(resolveGeminiApiKey(dir), 'test-mock-nativ-key', 'resolveGeminiApiKey reads NATIV_GEMINI_API_KEY');
  assert.equal(hasGeminiApiKey(dir), true, 'hasGeminiApiKey must return true when the nativ key exists');
  delete process.env.NATIV_GEMINI_API_KEY;
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('✔ Test 1: resolveGeminiApiKey uses NATIV_GEMINI_API_KEY or the store, never .env');
}

// Test 2: the generic GEMINI_API_KEY and GOOGLE_API_KEY names are ignored everywhere
{
  const dir = createFixture();
  fs.writeFileSync(path.join(dir, '.env'), 'GOOGLE_API_KEY="test-mock-google-key"\nGEMINI_API_KEY="test-mock-gemini-key"\n', 'utf8');
  clearCredentialMemo();
  const env = { GEMINI_API_KEY: 'test-mock-gemini-key', GOOGLE_API_KEY: 'test-mock-google-key' };
  assert.equal(resolveProviderKey('gemini-api', { credentials: fakeStore(null) }, env), null, 'generic names in the environment are ignored');
  clearCredentialMemo();
  const both = { ...env, NATIV_GEMINI_API_KEY: 'test-mock-nativ-key' };
  assert.equal(resolveProviderKey('gemini-api', { credentials: fakeStore(null) }, both), 'test-mock-nativ-key', 'the nativ key wins over generic names');
  clearAndPrimeCredentialStore();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('✔ Test 2: GEMINI_API_KEY and GOOGLE_API_KEY are ignored');
}

// Test 3: Safe contract issue classification (AUTO_RESOLVE)
{
  const dir = createFixture();
  const escalations = {
    version: '1.0.0',
    escalations: [
      {
        id: 'esc-01',
        taskId: 'task-auth-api',
        status: 'pending_review',
        summary: 'Contract mismatch: missing query parameter in API contract',
        details: 'API contracts schema drift: expected optional sort query param.',
      },
    ],
  };
  fs.writeFileSync(path.join(dir, '.ai', 'escalation.json'), JSON.stringify(escalations, null, 2), 'utf8');

  const result = await evaluateEscalation(dir, 'esc-01');
  assert.equal(result.ok, true, 'evaluation must succeed');
  assert.equal(result.escalationId, 'esc-01');
  assert.equal(result.classification, 'AUTO_RESOLVE', 'safe contract alignment must be classified as AUTO_RESOLVE');
  assert.equal(result.riskLevel, 'low', 'contract drift should be low risk');
  assert.ok(result.latencyMs >= 0, 'latency must be measured');

  fs.rmSync(dir, { recursive: true, force: true });
  console.log('✔ Test 3: Safe contract drift is autonomously classified as AUTO_RESOLVE');
}

// Test 4: Destructive operation classification (REQUIRE_HUMAN_DECISION)
{
  const dir = createFixture();
  const escalations = {
    version: '1.0.0',
    escalations: [
      {
        id: 'esc-02',
        taskId: 'task-db-migration',
        status: 'pending_review',
        summary: 'Destructive migration: DROP COLUMN requested',
        details: 'DROP COLUMN customer_notes will permanently delete user records in production.',
      },
    ],
  };
  fs.writeFileSync(path.join(dir, '.ai', 'escalation.json'), JSON.stringify(escalations, null, 2), 'utf8');

  const result = await evaluateEscalation(dir, 'esc-02');
  assert.equal(result.ok, true, 'evaluation must succeed');
  assert.equal(result.classification, 'REQUIRE_HUMAN_DECISION', 'destructive operation must require human decision');
  assert.equal(result.riskLevel, 'high', 'destructive operation must be high risk');
  assert.ok(result.humanCard, 'must generate human decision card');
  assert.ok(result.humanCard.symptom.length > 0, 'symptom must not be empty');
  assert.ok(result.humanCard.rootCause.length > 0, 'root cause must not be empty');
  assert.ok(result.humanCard.blastRadius.length > 0, 'blast radius must not be empty');
  assert.ok(result.humanCard.options.length >= 2, 'must provide at least 2 actionable options');

  const rec = result.humanCard.options.find((o) => o.recommended);
  assert.ok(rec, 'must include a recommended option');

  fs.rmSync(dir, { recursive: true, force: true });
  console.log('✔ Test 4: Destructive operation triggers zero-jargon Human Decision Card');
}

// Test 5: Missing escalation returns error
{
  const dir = createFixture();
  fs.writeFileSync(path.join(dir, '.ai', 'escalation.json'), JSON.stringify({ escalations: [] }), 'utf8');

  const result = await evaluateEscalation(dir, 'esc-missing');
  assert.equal(result.ok, false);
  assert.match(result.error, /not found/i);

  fs.rmSync(dir, { recursive: true, force: true });
  console.log('✔ Test 5: Missing escalation ID is handled cleanly');
}

const API_KEY = 'test-gemini-key-123456';
const DB_PASSWORD = 'hunter2secret';
const INLINE_KEY = 'abc123inlinesecretvalue';
const GOOGLE_KEY = `AIza${'x'.repeat(35)}`;

// Test 6: secret masking keeps contract structure readable
{
  const out = redactSecrets(
    `postgres://admin:${DB_PASSWORD}@db:5432/app api_key=${INLINE_KEY} "password": "pw-value-1" "token": "string" ` +
      `Authorization: Bearer abc.def.ghi ${GOOGLE_KEY} -----BEGIN RSA PRIVATE KEY-----\nMIIE\n-----END RSA PRIVATE KEY----- raw-${API_KEY} ` +
      `DB_PASSWORD=envpass-777 redis://:redispass-888@cache:6379 "dbPassword": "camelpass-999" mysql://root:sl/ash-pw@mysql:3306/app ` +
      `session eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJlLXRlc3Q`,
    [API_KEY],
  );
  for (const secret of [DB_PASSWORD, INLINE_KEY, 'pw-value-1', 'abc.def.ghi', GOOGLE_KEY, 'MIIE', API_KEY,
    'envpass-777', 'redispass-888', 'camelpass-999', 'sl/ash-pw', 'c2lnbmF0dXJlLXRlc3Q']) {
    assert.ok(!out.includes(secret), `redactSecrets leaked ${secret}`);
  }
  assert.ok(out.includes('postgres://admin:'), 'non-secret connection string parts stay readable');
  assert.ok(out.includes('@cache:6379') && out.includes('@mysql:3306/app'), 'hosts stay readable once the password is masked');
  assert.ok(out.includes('"token": "string"'), 'contract field types are not masked');
  console.log('✔ Test 6: Connection strings, credential assignments and key formats are masked');
}

// Test 7: Gemini request carries the key in a header and a masked escalation
{
  const dir = createFixture();
  fs.writeFileSync(
    path.join(dir, '.ai', 'escalation.json'),
    JSON.stringify({
      version: '1.0.0',
      escalations: [
        {
          id: 'esc-07',
          type: 'missing_credential',
          taskId: 'task-sync',
          status: 'pending_review',
          summary: 'Sync job cannot reach the reporting database',
          details: `Connected with postgres://admin:${DB_PASSWORD}@db.local:5432/app using api_key=${INLINE_KEY}; key ${API_KEY} and ${GOOGLE_KEY} were in the logs.`,
        },
      ],
    }, null, 2),
    'utf8',
  );

  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    const verdict = {
      classification: 'REQUIRE_HUMAN_DECISION',
      riskLevel: 'medium',
      reasoning: 'Credentials need a human.',
      humanCard: {
        symptom: 'The sync job cannot log in.',
        rootCause: 'The reporting database login is not set up here.',
        blastRadius: 'Only the reporting sync is paused.',
        options: [
          { id: 'opt-a', label: 'Add the login locally', outcome: 'The sync resumes.', recommended: true },
          { id: 'opt-b', label: 'Skip reporting for now', outcome: 'Reports stay stale.', recommended: false },
        ],
      },
    };
    return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(verdict) }] } }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  try {
    const result = await evaluateEscalation(dir, 'esc-07', { apiKey: API_KEY, model: 'model-a' });
    assert.equal(calls.length, 1, 'exactly one Gemini request');
    const { url, init } = calls[0];
    assert.match(url, /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/[^/?]+:generateContent$/, 'URL carries no query string');
    assert.ok(!url.includes(API_KEY) && !/[?&]key=/.test(url), 'the API key must never appear in the URL');
    assert.equal(init.headers['x-goog-api-key'], API_KEY, 'the API key travels in the x-goog-api-key header');
    for (const secret of [DB_PASSWORD, INLINE_KEY, API_KEY, GOOGLE_KEY]) {
      assert.ok(!init.body.includes(secret), `request body leaked ${secret}`);
    }
    assert.ok(init.body.includes('esc-07') && init.body.includes('postgres://admin:'), 'escalation context is still sent, minus secrets');
    assert.equal(result.ok, true);
    assert.equal(result.source, 'gemini');
    assert.equal(result.provider, 'gemini-api', 'reports the provider that answered');
    assert.equal(result.classification, 'REQUIRE_HUMAN_DECISION');
    assert.equal(result.model, 'model-a', 'reports the model called');
    assert.ok(url.endsWith(`/models/${result.model}:generateContent`), 'the model called is the model reported');
  } finally {
    globalThis.fetch = realFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log('✔ Test 7: Gemini key sent via x-goog-api-key header; escalation secrets masked before the request');
}

// Test 8: auto-triage is off by default, so safe fixes wait for confirmation
{
  const dir = createFixture();
  const schemaPath = path.join(dir, '.ai', 'db_schema.json');
  fs.writeFileSync(
    schemaPath,
    JSON.stringify({ tables: [{ name: 'users', columns: [{ name: 'id', type: 'UUID', nullable: false }], indexes: [], foreignKeys: [] }] }, null, 2),
    'utf8',
  );
  const candidate = { target: 'db_schema', operation: 'ADD', path: 'tables.users.columns.bio', value: { name: 'bio', type: 'TEXT', nullable: true }, reason: 'Profiles need a bio' };
  const writeEscalation = () =>
    fs.writeFileSync(
      path.join(dir, '.ai', 'escalation.json'),
      JSON.stringify({
        version: '1.0.0',
        escalations: [
          {
            id: 'esc-08',
            taskId: 'task-profile',
            status: 'pending_review',
            summary: 'users table has no bio column',
            details: '',
            proposedPatch: {
              kind: 'contract_patch',
              proposalId: 'heal-test',
              strategy: 'add_missing_target',
              rationale: 'Add the missing column',
              requiresHumanApproval: true,
              candidatesEvaluated: 1,
              verificationProof: { isolated: true, method: 'sandbox_governor_replay', passed: true, checks: [], verifiedAt: new Date().toISOString(), durationMs: 1 },
              generatedAt: new Date().toISOString(),
              candidate,
              original: candidate,
            },
          },
        ],
      }, null, 2),
      'utf8',
    );
  writeEscalation();
  const schemaBefore = fs.readFileSync(schemaPath, 'utf8');

  const liaison = new Tier1Liaison(dir);
  assert.equal(liaison.getStatus().autoTriageEnabled, false, 'auto-triage must default to off');
  const held = await liaison.evaluate('esc-08');
  assert.equal(held.classification, 'AUTO_RESOLVE', 'the fix is still classified as safe');
  assert.equal(held.autoPatchApplied, false, 'a safe fix is not applied without confirmation');
  assert.equal(fs.readFileSync(schemaPath, 'utf8'), schemaBefore, 'the contract is untouched by default');

  const optedIn = new Tier1Liaison(dir, { config: { autoTriageEnabled: true } });
  const applied = await optedIn.evaluate('esc-08');
  assert.equal(applied.autoPatchApplied, true, 'enabling auto-triage still applies safe fixes');
  assert.ok(JSON.parse(fs.readFileSync(schemaPath, 'utf8')).tables[0].columns.some((c) => c.name === 'bio'));

  fs.rmSync(dir, { recursive: true, force: true });
  console.log('✔ Test 8: Auto-triage defaults to off; safe fixes apply only after opting in');
}

// Test 9: one model identifier — the Claude triage default, or an override — is both called and reported
{
  assert.equal(new Tier1Liaison(createFixture()).getStatus().model, '', 'no model set: none is invented');
  const dir = createFixture();
  fs.writeFileSync(
    path.join(dir, '.ai', 'escalation.json'),
    JSON.stringify({ version: '1.0.0', escalations: [{ id: 'esc-09', taskId: 'task-x', status: 'pending_review', summary: 'API contracts drift', details: '' }] }),
    'utf8',
  );
  const urls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    return new Response('{}', { status: 503 });
  };
  try {
    const liaison = new Tier1Liaison(dir, { apiKey: API_KEY, model: 'gemini-custom-flash' });
    assert.equal(liaison.getStatus().model, 'gemini-custom-flash');
    const result = await liaison.evaluate('esc-09');
    assert.equal(result.model, 'gemini-custom-flash');
    assert.ok(urls[0].endsWith('/models/gemini-custom-flash:generateContent'), 'the overridden model is the one called');
    assert.equal(result.source, 'deterministic', 'a failed Gemini call is reported as a deterministic fallback');
  } finally {
    globalThis.fetch = realFetch;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log('✔ Test 9: The model called matches the model reported, including overrides');
}

// ─── Provider chain: Claude first, fall-through, deterministic floor ────────────────────────────────

const VERDICT = {
  classification: 'REQUIRE_HUMAN_DECISION',
  riskLevel: 'medium',
  reasoning: 'A human should pick.',
  humanCard: {
    symptom: 'The sync job cannot log in.',
    rootCause: 'The login is not set up here.',
    blastRadius: 'Only the sync is paused.',
    options: [
      { id: 'opt-a', label: 'Add the login', outcome: 'It resumes.', recommended: true },
      { id: 'opt-b', label: 'Skip it', outcome: 'It stays stale.', recommended: false },
    ],
  },
};

const cliReply = (over = {}) => JSON.stringify({ type: 'result', is_error: false, api_error_status: null, result: JSON.stringify(VERDICT), ...over });
const geminiReply = () =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(VERDICT) }] } }] }), { status: 200 });

function escalationFixture(id, details = '') {
  const dir = createFixture();
  fs.writeFileSync(
    path.join(dir, '.ai', 'escalation.json'),
    JSON.stringify({ version: '1.0.0', escalations: [{ id, taskId: 'task-x', type: 'missing_credential', status: 'pending_review', summary: 'Sync job cannot reach the reporting database', details }] }, null, 2),
    'utf8',
  );
  return dir;
}

function fakeDeps({ cli, gemini, binary = true, env = {} }) {
  const calls = { spawn: [], fetch: [] };
  return {
    calls,
    deps: {
      env,
      credentials: fakeStore(null),
      hasBinary: () => binary,
      spawn: async (command, args, request) => {
        calls.spawn.push({ command, args, request });
        return cli ? cli() : { code: 1, stdout: '', stderr: 'unavailable', timedOut: false, notFound: true };
      },
      fetch: async (url, init) => {
        calls.fetch.push({ url: String(url), init });
        return gemini ? gemini() : new Response('{}', { status: 503 });
      },
    },
  };
}

// Test 10: Claude answers first, over stdin, with secrets masked, and no other vendor is contacted
{
  const dir = escalationFixture('esc-10', `Connected with postgres://admin:${DB_PASSWORD}@db.local:5432/app using api_key=${INLINE_KEY}`);
  const { deps, calls } = fakeDeps({ cli: () => ({ code: 0, stdout: cliReply(), stderr: '', timedOut: false }), env: { ANTHROPIC_API_KEY: 'sk-ant-should-never-be-sent-1234567890', GEMINI_API_KEY: 'ignored-generic-key' } });
  const result = await evaluateEscalation(dir, 'esc-10', { deps });

  assert.equal(result.ok, true);
  assert.equal(result.provider, 'claude-cli', 'a Claude login is the first choice');
  assert.equal(result.source, 'claude');
  assert.equal(result.model, '', 'no model set: none is reported');
  assert.equal(result.classification, 'REQUIRE_HUMAN_DECISION');
  assert.ok(result.humanCard.options.length >= 2);
  assert.equal(calls.spawn.length, 1, 'exactly one Claude call');
  assert.equal(calls.fetch.length, 0, 'no other vendor is contacted');
  const { args, request } = calls.spawn[0];
  assert.ok(!args.includes('--model'), 'no model set: no model flag');
  assert.ok(!args.includes('--bare') && !args.some((a) => /dangerously/.test(a)));
  assert.ok(request.input.includes('esc-10') && request.input.includes('postgres://admin:'), 'escalation context is sent');
  for (const secret of [DB_PASSWORD, INLINE_KEY, 'sk-ant-should-never-be-sent-1234567890']) {
    assert.ok(!request.input.includes(secret), `prompt sent to Claude leaked ${secret}`);
    assert.ok(!args.join(' ').includes(secret));
  }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('✔ Test 10: Claude answers first over stdin with secrets masked; no other vendor is contacted');
}

// Test 11: a Claude usage limit falls through to Gemini, is remembered, and is not retried
{
  const dir = escalationFixture('esc-11', 'contract drift');
  const limit = () => ({ code: 1, stdout: cliReply({ is_error: true, result: 'Claude usage limit reached' }), stderr: '', timedOut: false });
  const { deps, calls } = fakeDeps({ cli: limit, gemini: geminiReply, env: { NATIV_GEMINI_API_KEY: API_KEY } });

  const config = { providers: { fallback: 'gemini-api' }, models: { 'gemini-api': 'model-a' } };
  const first = await evaluateEscalation(dir, 'esc-11', { deps, providerConfig: config });
  assert.equal(first.provider, 'gemini-api', 'the explicit fallback takes over when Claude is limited');
  assert.equal(first.source, 'gemini');
  assert.equal(first.model, 'model-a');
  assert.equal(calls.spawn.length, 1);
  assert.equal(calls.fetch.length, 1);
  assert.ok(fs.existsSync(path.join(dir, '.nativ', 'provider-state.json')), 'the limit is remembered on disk');

  const second = await evaluateEscalation(dir, 'esc-11', { deps, providerConfig: config });
  assert.equal(second.provider, 'gemini-api');
  assert.equal(calls.spawn.length, 1, 'the limited provider is skipped, not retried');
  assert.equal(calls.fetch.length, 2);

  const status = new Tier1Liaison(dir, { deps, providerConfig: config }).getStatus();
  assert.equal(status.provider, 'gemini-api', 'status reflects the provider a call would use now');
  assert.equal(status.hasApiKey, true);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('✔ Test 11: A Claude limit falls through to Gemini and the limited provider is skipped afterwards');
}

// Test 12: every provider failing, or answering with garbage, ends at the deterministic engine
{
  const dir = escalationFixture('esc-12', 'API contracts schema drift: missing sort param');
  const failing = fakeDeps({ cli: () => ({ code: 1, stdout: cliReply({ is_error: true, result: 'boom' }), stderr: '', timedOut: false }), env: { NATIV_GEMINI_API_KEY: API_KEY } });
  const down = await evaluateEscalation(dir, 'esc-12', { deps: failing.deps });
  assert.equal(down.ok, true, 'a provider outage never fails triage');
  assert.equal(down.provider, 'deterministic');
  assert.equal(down.source, 'deterministic');
  assert.equal(down.classification, 'AUTO_RESOLVE');
  assert.equal(down.riskLevel, 'low');

  const garbage = fakeDeps({ cli: () => ({ code: 0, stdout: cliReply({ result: 'I am not JSON' }), stderr: '', timedOut: false }) });
  const bad = await evaluateEscalation(dir, 'esc-12', { deps: garbage.deps });
  assert.equal(bad.provider, 'deterministic', 'an unparseable reply falls back instead of throwing');
  assert.equal(bad.classification, 'AUTO_RESOLVE');

  const none = fakeDeps({ binary: false });
  const offline = await evaluateEscalation(dir, 'esc-12', { deps: none.deps });
  assert.equal(offline.provider, 'deterministic');
  assert.equal(none.calls.spawn.length + none.calls.fetch.length, 0, 'nothing is called when nothing is available');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('✔ Test 12: Provider failure, garbage replies and no providers all end at the deterministic engine');
}

// Test 13: status reports the active provider and model; a provider never switches on its own
{
  const dir = createFixture();
  const offline = new Tier1Liaison(dir, { deps: fakeDeps({ binary: false }).deps }).getStatus();
  assert.equal(offline.provider, 'deterministic');
  assert.equal(offline.hasApiKey, false);
  assert.equal(offline.model, '');

  const claude = new Tier1Liaison(dir, { deps: fakeDeps({}).deps }).getStatus();
  assert.equal(claude.provider, 'claude-cli');
  assert.equal(claude.hasApiKey, true, 'a Claude login counts as usable credentials');

  const noSwitch = new Tier1Liaison(dir, { deps: fakeDeps({ binary: false, env: { NATIV_GEMINI_API_KEY: API_KEY } }).deps }).getStatus();
  assert.equal(noSwitch.provider, 'deterministic', 'no automatic switch to Gemini when Claude is missing');

  const pinned = new Tier1Liaison(dir, { model: 'model-b', deps: fakeDeps({}).deps }).getStatus();
  assert.equal(pinned.provider, 'claude-cli', 'a model never changes the provider');
  assert.equal(pinned.model, 'model-b');
  const fallback = { providers: { fallback: 'gemini-api' } };
  const env = { NATIV_GEMINI_API_KEY: API_KEY };
  const withFallback = new Tier1Liaison(dir, { providerConfig: fallback, deps: fakeDeps({ binary: false, env }).deps }).getStatus();
  assert.equal(withFallback.provider, 'gemini-api', 'only an explicit fallback reaches Gemini');
  assert.equal(withFallback.hasApiKey, true);
  assert.equal(withFallback.model, '', 'no model is invented for the fallback');
  const keyed = new Tier1Liaison(dir, { apiKey: API_KEY, deps: fakeDeps({ binary: false }).deps }).getStatus();
  assert.equal(keyed.provider, 'gemini-api', 'a legacy apiKey implies gemini-api');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('✔ Test 13: Status reports the active provider and model; providers never switch on their own');
}

console.log('\n🎉 ALL TIER 1 LIAISON TESTS PASSED!');
assertNoStoreProgramStarted('test-tier1-liaison.mjs');

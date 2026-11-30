import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

console.log('--- Network egress guard ---');

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWED_HOSTS = new Set([
  'api.anthropic.com',
  'api.openai.com',
  'generativelanguage.googleapis.com',
  'localhost',
  '127.0.0.1',
]);

// Files that may call out to a URL that is not a literal provider host, and why.
const CALL_SITE_FILES = {
  'src/providers/claude-api.ts': 'Anthropic API (const API)',
  'src/providers/openai-api.ts': 'OpenAI API (const BASE_URL)',
  'src/providers/gemini.ts': 'Gemini API literals',
  'src/core/notify.ts': 'owner-configured notify webhook',
  'src/core/test-generator.ts': 'generated API tests hit the developer base URL (localhost default)',
  'src/server/studio-ui/shell/core.ts': 'Studio UI fetches its own origin',
};
// Files that may mention a non-provider host in text only (docs, examples, schema ids).
const HOST_TEXT_FILES = {
  'src/commands/doctor.ts': 'install hint text',
  'src/commands/notify.ts': 'example webhook in help text',
  'src/core/telemetry.ts': 'json-schema $schema id',
  'src/governor/store.ts': 'json-schema $schema id',
  'src/server/routes/db-routes.ts': 'json-schema $schema id',
  'src/index.ts': 'help text',
  'src/mcp/server.ts': 'help text',
};
// Database drivers connect only to URLs from the developer's own config.
const DB_DRIVER_FILES = new Set([
  'src/db/introspector.ts',
  'src/db/data-engine.ts',
  'src/db/sqlite.ts',
]);

const CALL_RE =
  /(?<![.\w])fetch\(|\bdoFetch\(|\bhttps?\.(request|get)\(|\bnew WebSocket\(|\bbaseURL\s*:|\bbaseUrl\s*:\s*['"`]/;
const URL_RE = /https?:\/\/([a-z0-9.-]+)/gi;

const files = execFileSync('git', ['ls-files', 'src'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter((f) => /\.(ts|tsx|js|mjs)$/.test(f));
assert.ok(files.length > 50, 'expected tracked source files');

function isComment(line) {
  const t = line.trim();
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*');
}

const violations = [];
for (const file of files) {
  const lines = fs.readFileSync(path.join(root, file), 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (isComment(line)) return;
    const where = `${file}:${i + 1}`;
    if (CALL_RE.test(line) && !CALL_SITE_FILES[file] && !DB_DRIVER_FILES.has(file)) {
      violations.push(`${where} outbound call in a file not on the allow list`);
    }
    for (const m of line.matchAll(URL_RE)) {
      const host = m[1].toLowerCase();
      if (ALLOWED_HOSTS.has(host)) continue;
      if (HOST_TEXT_FILES[file]) continue;
      violations.push(`${where} URL host ${host} is not allowed`);
    }
  });
}

// Provider files must stay pinned to their own host.
const pins = {
  'src/providers/claude-api.ts': 'https://api.anthropic.com',
  'src/providers/openai-api.ts': 'https://api.openai.com',
  'src/providers/gemini.ts': 'https://generativelanguage.googleapis.com',
};
for (const [file, prefix] of Object.entries(pins)) {
  const text = fs.readFileSync(path.join(root, file), 'utf8');
  assert.ok(text.includes(prefix), `${file} should pin ${prefix}`);
}

// The webhook is only sent after the https-or-localhost check.
const notify = fs.readFileSync(path.join(root, 'src/core/notify.ts'), 'utf8');
assert.ok(/isAllowedWebhook\(webhook\)/.test(notify), 'notify must filter webhooks');

assert.deepEqual(violations, [], `Disallowed outbound calls:\n${violations.join('\n')}`);
console.log('PASS network egress limited to provider APIs, localhost and the owner webhook');

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { roleSystemPrompt } from '../dist/runner/role-run.js';

const templates = fileURLToPath(new URL('../templates/claude-agents/', import.meta.url));
const shipped = (role) => fs.readFileSync(path.join(templates, `${role}.md`), 'utf8')
  .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim();

const project = fs.mkdtempSync(path.join(os.tmpdir(), 'nativ-role-prompt-'));
try {
  // A plugin install writes no .claude/agents: the headless verifier still gets nativ's full guide.
  assert.equal(roleSystemPrompt(project, 'verifier'), shipped('verifier'));
  assert.match(roleSystemPrompt(project, 'verifier'), /You are the \*\*Verifier\*\*/);
  assert.equal(roleSystemPrompt(project, 'architect'), shipped('architect'));
  assert.equal(roleSystemPrompt(project, 'documenter'), shipped('documenter'));

  // The project's own agent file wins over the shipped guide.
  const local = path.join(project, '.claude', 'agents');
  fs.mkdirSync(local, { recursive: true });
  fs.writeFileSync(path.join(local, 'verifier.md'), '---\nname: verifier\n---\nLocal verifier guide.\n');
  assert.equal(roleSystemPrompt(project, 'verifier'), 'Local verifier guide.');

  // A role nativ ships no guide for keeps the short fallback.
  assert.equal(roleSystemPrompt(project, 'pm'), 'You are the nativ pm. Follow the task prompt exactly.');
} finally {
  fs.rmSync(project, { recursive: true, force: true });
}

console.log('role system prompt: ok');

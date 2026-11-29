// The documenter has no shell: Bash could write outside the hook's scope check (Edit and Write only).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const files = ['templates/claude-agents/documenter.md', 'plugin/agents/documenter.md'];
const writeTools = new Set(['Edit', 'Write']);
const readTools = new Set(['Read', 'Grep', 'Glob']);

const toolsLine = (text) => {
  const line = text.split('\n').find((l) => l.startsWith('tools:'));
  assert.ok(line, 'frontmatter must declare a tools line');
  return line.slice('tools:'.length).split(',').map((t) => t.trim());
};

for (const rel of files) {
  const tools = toolsLine(fs.readFileSync(path.join(root, rel), 'utf8'));
  assert.ok(!tools.includes('Bash'), `${rel} must not list Bash`);
  for (const tool of tools) {
    const isNativMcp = /^mcp__(plugin_nativ_)?nativ__/.test(tool);
    const allowed = readTools.has(tool) || writeTools.has(tool) || isNativMcp;
    assert.ok(allowed, `${rel} lists ${tool}, which can write outside Edit and Write`);
  }
}
console.log('documenter tools test passed');

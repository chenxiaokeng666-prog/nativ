import assert from 'node:assert/strict';
import fs from 'node:fs';

function frontMatter(file) {
  const text = fs.readFileSync(file, 'utf8');
  const match = text.match(/^---\n([\s\S]*?)\n---/);
  assert.ok(match, `${file} has front matter`);
  return match[1];
}

for (const agent of ['worker', 'verifier']) {
  const fields = frontMatter(`templates/claude-agents/${agent}.md`);
  const turns = fields.match(/^maxTurns:\s*(\d+)\s*$/m);
  assert.ok(turns, `${agent} sets maxTurns`);
  assert.equal(Number(turns[1]), 40, `${agent} allows 40 turns`);
}
const documenterTools = frontMatter('templates/claude-agents/documenter.md').match(/^tools:.*$/m);
assert.ok(documenterTools, 'documenter sets tools');
assert.match(documenterTools[0], /mcp__nativ__nativ_task_list/, 'documenter can list tasks');
console.log('agent turn limits tests passed');

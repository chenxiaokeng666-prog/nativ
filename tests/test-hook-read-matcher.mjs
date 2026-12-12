import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PRE_TOOL_USE_MATCHER } from '../dist/core/setup/types.js';
import { buildDesiredConfig, resolveCliInvocation } from '../dist/core/setup-assets.js';
import { geminiHookGroups } from '../dist/core/setup/gemini-hooks.js';
import { antigravityHookEntry } from '../dist/core/setup/antigravity-hooks.js';

delete process.env.GEMINI_API_KEY;
delete process.env.GOOGLE_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.OPENAI_API_KEY;
delete process.env.NATIV_ANTHROPIC_API_KEY;
delete process.env.NATIV_OPENAI_API_KEY;
delete process.env.NATIV_GEMINI_API_KEY;
process.env.NATIV_PROVIDER_CHILD = '1';

console.log('--- Starting Hook Read Matcher Tests ---');

const EXISTING = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash', 'PowerShell', 'Agent', 'Task',
  'WebSearch', 'WebFetch'];
const READS = ['Read', 'Grep', 'Glob'];
const hits = (matcher, tool) => new RegExp(`^(?:${matcher})$`).test(tool);

for (const tool of [...EXISTING, ...READS]) {
  assert.ok(hits(PRE_TOOL_USE_MATCHER, tool), `generated matcher routes ${tool}`);
}
assert.ok(!hits(PRE_TOOL_USE_MATCHER, 'TodoWrite'), 'unrelated tools stay unrouted');

const plugin = JSON.parse(fs.readFileSync(new URL('../plugin/hooks/hooks.json', import.meta.url), 'utf8'));
const group = plugin.hooks.PreToolUse[0];
assert.ok(group.hooks[0].command.includes('hook check'), 'plugin PreToolUse runs hook check');
for (const tool of [...EXISTING, ...READS]) {
  assert.ok(hits(group.matcher, tool), `plugin matcher routes ${tool}`);
}
assert.equal(group.matcher, PRE_TOOL_USE_MATCHER, 'plugin matches the generated matcher');

const desired = buildDesiredConfig(resolveCliInvocation({ command: 'nativ' }));
const gemini = geminiHookGroups(desired).BeforeTool[0].matcher.split('|');
const GEMINI_OLD = ['write_file', 'replace', 'run_shell_command', 'web_fetch', 'google_web_search'];
const GEMINI_READ = ['read_file', 'read_many_files', 'glob', 'grep_search', 'list_directory'];
assert.deepEqual(gemini, [...GEMINI_OLD, ...GEMINI_READ], 'gemini keeps its entries and adds the read tools');

const anti = antigravityHookEntry(desired).PreToolUse[0].matcher.split('|');
const ANTI_OLD = ['run_command', 'write_file', 'write_to_file', 'replace_file_content',
  'multi_replace_file_content'];
const ANTI_READ = ['view_file', 'grep_search', 'find_by_name', 'list_dir'];
assert.deepEqual(anti, [...ANTI_OLD, ...ANTI_READ], 'antigravity keeps its entries and adds the read tools');

console.log('✅ Hook read matcher tests passed');

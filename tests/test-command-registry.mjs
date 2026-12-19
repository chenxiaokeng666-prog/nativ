// Pins today's deny list, MCP tool names and palette rows as written-out values.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const load = (rel) => import(pathToFileURL(path.join(root, 'dist', rel)).href);
const { buildDesiredConfig } = await load('core/setup/config-merger.js');
const policy = await load('modules/state/command-policy.js');

const HUMAN_WORDS = [
  'task unlock', 'learn approve', 'learn reject', 'plan approve', 'plan reject',
  'plan agree', 'style decide', 'digest undo', 'digest seen', 'db sync', 'forget', 'unsetup',
  'delegate grant', 'delegate revoke',
];
const SECRETS = [
  'Read(./.env)', 'Read(./.env.local)', 'Read(./.env.development)', 'Read(./.env.development.local)',
  'Read(./.env.production)', 'Read(./.env.production.local)', 'Read(./**/*.pem)', 'Read(./**/*.key)',
  'Read(./.nativ/*.local.json)',
];
const block = (p) => [
  ...HUMAN_WORDS.map((w) => `Bash(${p} ${w} *)`),
  `Bash(${p} task complete * --no-verify)`,
  `Bash(${p} task complete * --no-verify *)`,
  `Bash(${p} migrate * --remove-old)`,
  `Bash(${p} migrate * --remove-old *)`,
];

// The deny list, rule by rule and in order.
const plain = buildDesiredConfig({ command: 'nativ', prefixArgs: [] }).deny;
assert.deepEqual(plain, [...block('nativ'), ...SECRETS], 'deny list for the nativ command');
assert.equal(plain[0], 'Bash(nativ task unlock *)');
assert.equal(plain.length, 27);
const wrapped = buildDesiredConfig({ command: 'node', prefixArgs: ['bin/cli.js'] }).deny;
assert.deepEqual(wrapped, [...block('node bin/cli.js'), ...block('nativ'), ...SECRETS], 'two prefixes');

const TOOLS = [
  'bench', 'check_instructions', 'contract_diff', 'db_diff', 'db_inspect', 'db_status', 'decide', 'digest',
  'doctor', 'evidence', 'finding_add', 'init', 'inbox',
  'learn_propose', 'milestone_archive', 'plan_propose', 'queue_status', 'queue_stop', 'review', 'risk',
  'scorecard', 'status', 'task_add', 'task_block', 'task_complete', 'task_escalate', 'task_list',
  'task_next', 'task_propose_patch', 'task_reclaim', 'task_show', 'task_start', 'test_gen', 'triage',
  'validate', 'verdict', 'verify', 'worktree_create', 'worktree_list', 'worktree_merge', 'worktree_remove',
].sort();
assert.deepEqual(Object.values(policy.MCP_TOOLS).sort(), TOOLS, 'MCP tool names in the policy');
const mcpDir = path.join(root, 'src', 'mcp');
const mcpFiles = fs.readdirSync(mcpDir).filter((n) => n === 'server.ts' || /^tools-.*\.ts$/.test(n));
const serverText = mcpFiles.map((n) => fs.readFileSync(path.join(mcpDir, n), 'utf8')).join('\n');
const registered = [...serverText.matchAll(/registerNativTool\(\s*'(\w+)'/g)].map((m) => m[1]).sort();
assert.deepEqual(registered, TOOLS, 'tools registered in src/mcp');

assert.deepEqual(policy.HUMAN_ONLY_COMMANDS, HUMAN_WORDS);
assert.deepEqual(policy.HUMAN_ONLY_OPTIONS, [
  { command: 'task complete', flag: '--no-verify' },
  { command: 'migrate', flag: '--remove-old' },
]);
assert.deepEqual(policy.PALETTE_COMMANDS, [
  ['nativ watch', 'watch live agents activity runs'],
  ['nativ runs list', 'runs list history transcripts'],
  ['nativ scorecard', 'scorecard full team totals first try'],
  ['nativ scorecard --by role', 'scorecard by role team totals'],
  ['nativ bench', 'bench benchmark speed tests'],
]);

// Parse through the real commands; a stub load() captures the options the handler would get.
const { Command } = await import('commander');
const { buildCli } = await load('commands/registry/build-cli.js');
const { ALL_RECORDS, ALL_GROUPS } = await load('commands/registry/index.js');
const reaching = async (name, argv) => {
  let seen;
  const records = ALL_RECORDS.map((r) => (r.cli?.path.join(' ') === name
    ? { ...r, load: async () => (...args) => { seen = args; } }
    : r));
  const program = new Command().exitOverride();
  buildCli(program, records, ALL_GROUPS);
  await program.parseAsync(['node', 'nativ', name, ...argv]);
  assert.ok(seen, `${name} handler was called`);
  return seen[seen.length - 1];
};
const init = await reaching('init', ['--new-id', '--adopt', '--confirm', 'abc', '--legacy-state']);
assert.equal(init.newId, true);
assert.equal(init.adopt, true);
assert.equal(init.confirm, 'abc');
assert.equal(init.legacyState, true);
assert.equal((await reaching('migrate', ['--auto'])).auto, true);

// The server throws if the policy and its registrations differ, so it must build with the real list.
const { createMcpServer } = await load('mcp/server.js');
assert.ok(createMcpServer(root), 'server registers every policy tool');
console.log('command registry facts match');

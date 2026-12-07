import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Golden CLI help: built in-process, fixed width, no colours.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const snapshotPath = path.join(repoRoot, 'tests', 'fixtures', 'cli-help', 'snapshot.json');
const { createProgram } = await import(pathToFileURL(path.join(repoRoot, 'dist', 'index.js')).href);

function describeOption(o) {
  return {
    flags: o.flags, description: o.description, required: o.required, optional: o.optional,
    mandatory: o.mandatory, negate: o.negate, variadic: o.variadic, hidden: o.hidden,
    defaultValue: o.defaultValue ?? null, defaultValueDescription: o.defaultValueDescription ?? null,
    choices: o.argChoices ?? null,
  };
}

function describeCommand(cmd, trail) {
  cmd.configureHelp({ helpWidth: 80 });
  const entry = {
    name: trail.join(' '),
    aliases: cmd.aliases(),
    description: cmd.description(),
    arguments: cmd.registeredArguments.map((a) => ({
      name: a.name(), required: a.required, variadic: a.variadic,
      description: a.description, defaultValue: a.defaultValue ?? null, choices: a.argChoices ?? null,
    })),
    options: cmd.options.map(describeOption),
    help: cmd.helpInformation(),
  };
  const subs = cmd.commands.flatMap((c) => describeCommand(c, [...trail, c.name()]));
  return [entry, ...subs];
}

const program = createProgram();
const current = describeCommand(program, [program.name()]);
const text = JSON.stringify(current, null, 2) + '\n';

if (process.argv.includes('--write-snapshot')) {
  fs.writeFileSync(snapshotPath, text);
  console.log(`snapshot written: ${current.length} commands`);
  process.exit(0);
}

const expected = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
assert.equal(current.length, expected.length, 'command count changed');
current.forEach((c, i) => assert.deepStrictEqual(c, expected[i], `help drifted for "${c.name}"`));
console.log(`CLI help snapshot matches (${current.length} commands)`);

// ---- Command records (db, queue, runs, mcp) ----
const { RUN_RECORDS } = await import(pathToFileURL(path.join(repoRoot, 'dist', 'commands', 'registry', 'run.js')).href);
const { buildDesiredConfig } = await import(pathToFileURL(path.join(repoRoot, 'dist', 'core', 'setup', 'config-merger.js')).href);
const { ROLE_TABLE } = await import(pathToFileURL(path.join(repoRoot, 'dist', 'core', 'roles.js')).href);

const ids = RUN_RECORDS.map((r) => r.id);
assert.equal(new Set(ids).size, ids.length, 'record ids must be unique');

// Each record maps to exactly one command in the built program.
const names = current.map((c) => c.name);
for (const r of RUN_RECORDS) {
  const full = ['nativ', ...r.cli.path].join(' ');
  assert.equal(names.filter((n) => n === full).length, 1, `record ${r.id} must map to one command`);
}

// Each MCP name is a tool registered in server.ts, claimed once.
const serverText = fs.readFileSync(path.join(repoRoot, 'src', 'mcp', 'server.ts'), 'utf8');
const registered = new Set([...serverText.matchAll(/registerNativTool\(\s*'(\w+)'/g)].map((m) => m[1]));
const claimed = RUN_RECORDS.map((r) => r.mcpTool).filter((t) => t !== null);
assert.equal(new Set(claimed).size, claimed.length, 'an MCP tool is claimed twice');
for (const tool of claimed) assert.ok(registered.has(tool), `MCP tool ${tool} is not registered in server.ts`);

// Human-only flags match the deny rules in buildDesiredConfig.
const deny = buildDesiredConfig({ command: 'nativ', prefixArgs: [] }).deny;
const deniedPaths = new Set(
  deny.map((d) => /^Bash\(nativ ([a-z ]+?) \*/.exec(d)?.[1]).filter(Boolean),
);
const groups = new Set(RUN_RECORDS.map((r) => r.cli.path[0]));
for (const r of RUN_RECORDS) {
  const denied = deniedPaths.has(r.cli.path.join(' '));
  assert.equal(r.humanOnly, denied, `human-only flag of ${r.id} must match the deny rules`);
}
for (const p of deniedPaths) {
  if (!groups.has(p.split(' ')[0])) continue;
  assert.ok(RUN_RECORDS.some((r) => r.cli.path.join(' ') === p), `denied command "${p}" has no record`);
}

// Roles come from the role table: empty for human-only, non-empty otherwise.
const roleIds = new Set(ROLE_TABLE.map((r) => r.id));
for (const r of RUN_RECORDS) {
  if (r.humanOnly) assert.deepEqual(r.roles, [], `${r.id} is human-only, so it allows no role`);
  else assert.ok(r.roles.length > 0, `${r.id} needs roles`);
  for (const role of r.roles) assert.ok(roleIds.has(role), `${r.id}: ${role} is not in ROLE_TABLE`);
}
console.log(`command records match (${RUN_RECORDS.length} records)`);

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

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pages } from '../src/server/studio-ui/pages/index.ts';
import { commandsScript } from '../src/server/studio-ui/shell/commands.ts';
import { routerScript } from '../src/server/studio-ui/shell/router.ts';

console.log('--- Starting Studio Team page removal verification ---');
const P = 'src/server/studio-ui/pages/';
const ids = pages.map((p) => p.id);
assert.ok(!ids.includes('team'), 'no team page registered');
assert.ok(ids.includes('agents'), 'Agents stays');
assert.ok(!pages.some((p) => p.label === 'Team'), 'no page labelled Team');
for (const f of ['index.ts', 'script.ts', 'styles.ts']) {
  assert.ok(!fs.existsSync(P + 'team/' + f), 'team/' + f + ' is deleted');
}
assert.ok(!fs.existsSync(P + 'team'), 'team folder is gone');
assert.ok(routerScript.includes("team: 'agents'"), '#team opens Agents');
for (const page of pages) {
  assert.ok(!page.script.includes('href="#scorecard"'), page.id + ' links no removed Scorecard page');
  assert.ok(!page.script.includes('href="#team"'), page.id + ' links no removed Team page');
  assert.ok(!page.script.includes('/api/pipeline/scorecard?by=role'), page.id + ' has no team columns fetch');
}
assert.ok(commandsScript.includes("'nativ scorecard --by role'"), 'team totals are a named command');
assert.ok(commandsScript.includes("'nativ scorecard'"), 'full scorecard is a named command');
assert.ok(commandsScript.includes('copyCommand(row[0])'), 'the command is copied, never run');
const agents = pages.find((p) => p.id === 'agents');
assert.ok(!agents.script.includes('>First try<'), 'Agents has no first-try column');
console.log('team page removal ok');

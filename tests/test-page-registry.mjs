// Page registry: the page list, sidebar entries and moved hashes drive the shell scripts.
import assert from 'node:assert/strict';
import {
  pages, pageRecords, sidebarItems, movedHashes, sidebarItemsOf, movedHashesOf,
} from '../src/server/studio-ui/pages/index.ts';
import { routerScript } from '../src/server/studio-ui/shell/router.ts';
import { sidebarViewScript } from '../src/server/studio-ui/shell/sidebar-view.ts';
import { bootScript } from '../src/server/studio-ui/shell/boot.ts';

let failures = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  ok  ${name}`);
  } catch (err) {
    failures++;
    console.log(`  FAIL ${name}\n       ${err.message}`);
  }
}

const PAGE_IDS = [
  'home', 'review', 'tasks', 'flow', 'agents', 'worktrees',
  'benchmarks', 'models', 'database', 'transcripts', 'customize',
];
const SIDEBAR = [
  ['home', 'Mission Control', 'board'], ['agents', 'Agents', 'team'], ['tasks', 'Tasks', 'tasks'],
  ['review', 'Review', 'check'], ['benchmarks', 'Benchmarks', 'chart'],
  ['transcripts', 'Transcripts', 'chat'], ['models', 'Models & providers', 'chip'],
];
const MOVED = {
  activity: 'transcripts', team: 'agents', scorecard: 'benchmarks', flow: 'home', worktrees: 'home',
};

function orderIn(script) {
  const m = script.match(/Studio\.order = (\[.*\]);/);
  return JSON.parse(m[1]).map((p) => p.id);
}

test('pages are the written-out list, in order', () => {
  assert.deepEqual(pages.map((p) => p.id), PAGE_IDS);
});

test('boot script registers every page in order', () => {
  assert.deepEqual(orderIn(bootScript(pages)), PAGE_IDS);
});

test('boot script fails when a page is dropped', () => {
  const dropped = pages.filter((p) => p.id !== 'tasks');
  assert.throws(() => assert.deepEqual(orderIn(bootScript(dropped)), PAGE_IDS));
});

test('sidebar entries are the written-out list, in order', () => {
  assert.deepEqual(sidebarItems.map((i) => [i.id, i.label, i.icon]), SIDEBAR);
  for (const [id, label, icon] of SIDEBAR) {
    assert.ok(sidebarViewScript.includes(`['${id}', '${label}', '${icon}']`), id);
  }
});

test('every sidebar entry points at a registered page', () => {
  for (const item of sidebarItems) assert.ok(PAGE_IDS.includes(item.id), item.id);
});

test('moved hashes are the written-out map', () => {
  assert.deepEqual(movedHashes, MOVED);
  for (const [from, to] of Object.entries(MOVED)) {
    assert.ok(routerScript.includes(`${from}: '${to}'`), from);
  }
});

test('sidebar and moved hashes are derived from the page records', () => {
  const noAgents = pageRecords.map((r) => (r.page.id === 'agents' ? { ...r, sidebar: undefined } : r));
  assert.ok(!sidebarItemsOf(noAgents).some((i) => i.id === 'agents'));
  assert.equal(sidebarItemsOf(noAgents).length, SIDEBAR.length - 1);
  const noAlias = pageRecords.map((r) => (r.page.id === 'agents' ? { ...r, aliases: [] } : r));
  assert.equal(movedHashesOf(noAlias).team, undefined);
  assert.deepEqual(pages, pageRecords.map((r) => r.page));
});

if (failures) {
  console.log(`\n${failures} failed`);
  process.exit(1);
}
console.log('\nall passed');

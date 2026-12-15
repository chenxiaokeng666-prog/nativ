// nativ's [mcp_servers.nativ] table in .codex/config.toml: added, replaced and removed
// while every other byte of the file stays as it was.
import assert from 'node:assert/strict';
import { CODEX_CONFIG_FILE, mergeCodexMcp, removeCodexMcp } from '../dist/core/setup/codex-mcp.js';

console.log('--- Codex MCP table ---');

const server = { command: 'nativ', args: ['mcp'] };
const TABLE = '[mcp_servers.nativ]\ncommand = "nativ"\nargs = ["mcp"]\n';
const lines = (...rows) => rows.join('\n');

assert.equal(CODEX_CONFIG_FILE, '.codex/config.toml');

// No file yet: the table alone.
const fresh = mergeCodexMcp(null, server);
assert.deepEqual(fresh, { text: TABLE, changed: true });
assert.deepEqual(mergeCodexMcp('', server), { text: TABLE, changed: true });
console.log('✔ no file yet');

// Other tables and comments: the table goes after one blank line.
const config = lines(
  '# Codex settings for this project',
  'model = "o3" # default',
  '',
  '[mcp_servers.docs]',
  'command = "npx"',
  "args = ['-y', 'docs-mcp']",
  '',
  '[profiles.fast]',
  'model = "o4-mini"',
  '',
);
const appended = mergeCodexMcp(config, server);
assert.deepEqual(appended, { text: `${config}\n${TABLE}`, changed: true });
assert.equal(mergeCodexMcp('a = 1', server).text, `a = 1\n\n${TABLE}`);
const crlf = mergeCodexMcp('a = 1\r\n', server).text;
assert.equal(crlf, `a = 1\r\n\r\n${TABLE.replace(/\n/g, '\r\n')}`);
const json = mergeCodexMcp(null, { command: 'C:\\tools\\nativ "x"', args: [] }).text;
assert.ok(json.includes('command = "C:\\\\tools\\\\nativ \\"x\\""\nargs = []\n'), json);
console.log('✔ appends to a config with other tables and comments');

// A stale table: only its own lines change, up to its last line of content.
const stale = lines(
  'model = "o3"',
  '',
  '[ mcp_servers . "nativ" ]   # set up by hand',
  'command = "node"',
  'args = [',
  '  "/old/bin/cli.js",',
  '  "mcp",',
  ']',
  'startup_timeout_sec = 5',
  '',
  '# Fast profile',
  '[profiles.fast]',
  'model = "o4-mini"',
  '',
);
const tail = '\n# Fast profile\n[profiles.fast]\nmodel = "o4-mini"\n';
const replaced = mergeCodexMcp(stale, server);
assert.deepEqual(replaced, { text: `model = "o3"\n\n${TABLE}${tail}`, changed: true });
const withEnv = lines('[mcp_servers.nativ]', 'command = "old"', 'args = []', '', '[mcp_servers.nativ.env]',
  'TOKEN_FILE = "x"', '');
const envTail = '\n[mcp_servers.nativ.env]\nTOKEN_FILE = "x"\n';
assert.deepEqual(mergeCodexMcp(withEnv, server), { text: `${TABLE}${envTail}`, changed: true });
console.log('✔ replaces a stale nativ table');

// A second merge changes nothing.
for (const once of [fresh.text, appended.text, replaced.text, crlf]) {
  assert.deepEqual(mergeCodexMcp(once, server), { text: once, changed: false });
}
console.log('✔ a second merge changes nothing');

// Defined another way: the text comes back as it was, with a reason.
const dotted = 'mcp_servers.nativ.command = "nativ"\nmcp_servers.nativ.args = ["mcp"]\n';
const skipped = mergeCodexMcp(dotted, server);
assert.equal(skipped.text, dotted);
assert.equal(skipped.changed, false);
assert.match(skipped.skipped, /dotted keys/);
assert.match(mergeCodexMcp('[mcp_servers]\nnativ.command = "nativ"\n', server).skipped, /dotted keys/);
const inline = '[mcp_servers]\nnativ = { command = "nativ", args = [] }\n';
assert.deepEqual(mergeCodexMcp(inline, server), {
  text: inline, changed: false, skipped: 'mcp_servers.nativ is an inline table',
});
assert.match(mergeCodexMcp('mcp_servers = { docs = { command = "npx" } }\n', server).skipped, /inline table/);
// The same keys under another table are not nativ's server.
const profile = '[profiles.dev]\nmcp_servers.nativ.command = "x"\n';
assert.deepEqual(mergeCodexMcp(profile, server), { text: `${profile}\n${TABLE}`, changed: true });
console.log('✔ skipped when defined by dotted keys or an inline table');

// Remove: only nativ's table goes, with the blank line that set it apart.
assert.deepEqual(removeCodexMcp(appended.text), { text: config, changed: true });
assert.deepEqual(removeCodexMcp(replaced.text), { text: `model = "o3"\n${tail}`, changed: true });
assert.deepEqual(removeCodexMcp(crlf), { text: 'a = 1\r\n', changed: true });
assert.deepEqual(removeCodexMcp(config), { text: config, changed: false });
assert.deepEqual(removeCodexMcp(dotted), { text: dotted, changed: false });
console.log('✔ remove');

// Its sub-tables go with it, wherever they sit; other servers and similar names stay.
assert.deepEqual(removeCodexMcp(withEnv), { text: '', changed: true });
const crlfEnv = `a = 1\n\n${TABLE}${envTail}`.replace(/\n/g, '\r\n');
assert.deepEqual(removeCodexMcp(crlfEnv), { text: 'a = 1\r\n', changed: true });
const servers = lines(
  'model = "o3"',
  '',
  '[mcp_servers.nativ.env]',
  'TOKEN_FILE = "x"',
  '',
  '[mcp_servers.docs]',
  'command = "npx"',
  '',
  '[mcp_servers.docs.env]',
  'KEY = "v"',
  '',
  '[mcp_servers.nativ]',
  'command = "nativ"',
  '',
  '[ mcp_servers . "nativ" . env . extra ]',
  'A = "1"',
  '',
  '[mcp_servers.nativity]',
  'command = "nativity"',
  '',
  '[mcp_servers."nativ.env"]',
  'command = "other"',
  '',
);
const kept = lines(
  'model = "o3"',
  '',
  '[mcp_servers.docs]',
  'command = "npx"',
  '',
  '[mcp_servers.docs.env]',
  'KEY = "v"',
  '',
  '[mcp_servers.nativity]',
  'command = "nativity"',
  '',
  '[mcp_servers."nativ.env"]',
  'command = "other"',
  '',
);
assert.deepEqual(removeCodexMcp(servers), { text: kept, changed: true });
// Without nativ's table the server is the user's, here set by dotted keys: its sub-table stays.
const dottedEnv = `${dotted}${envTail}`;
assert.deepEqual(removeCodexMcp(dottedEnv), { text: dottedEnv, changed: false });
console.log('✔ remove takes the sub-tables too and leaves other servers');

// A file holding only nativ's table ends up empty.
assert.deepEqual(removeCodexMcp(fresh.text), { text: '', changed: true });
console.log('✔ removing the only table leaves an empty string');

console.log('--- Codex MCP table tests passed ---');

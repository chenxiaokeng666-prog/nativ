import { MCP_SERVER_NAME } from './types.js';

/** Codex loads MCP servers from this file once the owner trusts the project. */
export const CODEX_CONFIG_FILE = '.codex/config.toml';

const SERVER_PATH = ['mcp_servers', MCP_SERVER_NAME];
const SERVER_TABLE = SERVER_PATH.join('.');
// One part of a dotted key: bare, "basic" or 'literal', with the spaces TOML allows around it.
const KEY_PART = /^[ \t]*(?:([A-Za-z0-9_-]+)|"((?:[^"\\]|\\.)*)"|'([^']*)')[ \t]*/;
const BOUNDARY = /^[ \t]*\[/;
const EMPTY = /^[ \t]*(#.*)?\r?\n?$/;
const BLANK = /^[ \t]*\r?\n$/;

export interface CodexMcpServer {
  command: string;
  args: string[];
}

export interface CodexMcpEdit {
  text: string;
  changed: boolean;
}

export interface CodexMcpMerge extends CodexMcpEdit {
  /** Set when the file defines the server some other way; the text is then unchanged. */
  skipped?: string;
}

interface KeyRead {
  parts: string[];
  end: number;
}

interface TableRange {
  start: number;
  end: number;
}

const startsWith = (path: string[], prefix: string[]): boolean =>
  prefix.length <= path.length && prefix.every((part, i) => path[i] === part);

const isServerPath = (path: string[]): boolean =>
  path.length === SERVER_PATH.length && startsWith(path, SERVER_PATH);

/** nativ's own table or one of its sub-tables, such as [mcp_servers.nativ.env]. */
const isInServer = (path: string[]): boolean => startsWith(path, SERVER_PATH);

const isBlank = (line: string | undefined): boolean => line !== undefined && BLANK.test(line);

/** Each line keeps its own line ending, so joining them gives back every byte. */
const splitLines = (text: string): string[] => text.split(/(?<=\n)/);

/** Reads the dotted key at `from`: its unquoted parts and the index just past it. */
function readKey(line: string, from: number): KeyRead | null {
  const parts: string[] = [];
  let at = from;
  for (;;) {
    const part = KEY_PART.exec(line.slice(at));
    if (!part) return null;
    parts.push(part[1] ?? part[2] ?? part[3]);
    at += part[0].length;
    if (line[at] !== '.') return { parts, end: at };
    at += 1;
  }
}

/** The key path of a [table] header; null for any other line, [[array]] headers included. */
function headerPath(line: string): string[] | null {
  const open = BOUNDARY.exec(line);
  if (!open) return null;
  const key = readKey(line, open[0].length);
  if (!key || line[key.end] !== ']') return null;
  return EMPTY.test(line.slice(key.end + 1)) ? key.parts : null;
}

/** A key line that sets mcp_servers.nativ, or a key inside it, from outside its own table. */
function keyDefinition(table: string[], line: string): string | null {
  if (table.length >= SERVER_PATH.length || !startsWith(SERVER_PATH, table)) return null;
  const key = readKey(line, 0);
  if (!key || line[key.end] !== '=') return null;
  const full = [...table, ...key.parts];
  if (full.length > SERVER_PATH.length && startsWith(full, SERVER_PATH)) {
    return `${SERVER_TABLE} is defined with dotted keys`;
  }
  return startsWith(SERVER_PATH, full) ? `${full.join('.')} is an inline table` : null;
}

/** Why a [mcp_servers.nativ] header would clash with the file, or null when it would not. */
function otherDefinition(lines: string[]): string | null {
  let table: string[] = [];
  for (const line of lines) {
    const header = headerPath(line);
    if (header) {
      table = header;
      continue;
    }
    const reason = keyDefinition(table, line);
    if (reason) return reason;
  }
  return null;
}

/** A table's header and its last line of content; comments after that belong to what follows. */
function findTable(lines: string[], matches: (path: string[]) => boolean): TableRange | null {
  const start = lines.findIndex((line) => {
    const header = headerPath(line);
    return header !== null && matches(header);
  });
  if (start === -1) return null;
  let end = start;
  for (let i = start + 1; i < lines.length && !BOUNDARY.test(lines[i]); i++) {
    if (!EMPTY.test(lines[i])) end = i;
  }
  return { start, end };
}

function renderTable(server: CodexMcpServer, eol: string): string {
  // JSON strings are valid TOML basic strings.
  const lines = [
    `[${SERVER_TABLE}]`,
    `command = ${JSON.stringify(server.command)}`,
    `args = ${JSON.stringify(server.args)}`,
  ];
  return lines.map((line) => line + eol).join('');
}

/** Writes nativ's [mcp_servers.nativ] table; every other byte of the file stays as it was. */
export function mergeCodexMcp(text: string | null, server: CodexMcpServer): CodexMcpMerge {
  const current = text ?? '';
  const lines = splitLines(current);
  const skipped = otherDefinition(lines);
  if (skipped) return { text: current, changed: false, skipped };
  const eol = current.includes('\r\n') ? '\r\n' : '\n';
  const table = renderTable(server, eol);
  const found = findTable(lines, isServerPath);
  if (found) {
    const next = [...lines.slice(0, found.start), table, ...lines.slice(found.end + 1)].join('');
    return { text: next, changed: next !== current };
  }
  if (current === '') return { text: table, changed: true };
  const gap = current.endsWith('\n') ? eol : eol + eol;
  return { text: current + gap + table, changed: true };
}

/** The lines without one table and the blank line that set it apart from the rest. */
function cutTable(lines: string[], range: TableRange): string[] {
  let { start, end } = range;
  if (isBlank(lines[start - 1])) start -= 1;
  else if (start === 0 && isBlank(lines[end + 1])) end += 1;
  return [...lines.slice(0, start), ...lines.slice(end + 1)];
}

/** Removes nativ's table and its sub-tables, each with the blank line that set it apart. */
export function removeCodexMcp(text: string): CodexMcpEdit {
  let lines = splitLines(text);
  // Without nativ's own table, a sub-table belongs to a server the user defined another way.
  if (!findTable(lines, isServerPath)) return { text, changed: false };
  let found = findTable(lines, isInServer);
  while (found) {
    lines = cutTable(lines, found);
    found = findTable(lines, isInServer);
  }
  return { text: lines.join(''), changed: true };
}

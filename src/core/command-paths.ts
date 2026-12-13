import os from 'node:os';
import path from 'node:path';

export interface CommandEntry {
  source: string;
  name: string;
  command: string;
}

export interface CommandPathFinding {
  id: 'command-paths';
  severity: 'ok' | 'warn' | 'risk';
  message: string;
  fix: string;
}

export interface CommandPathRoots {
  projectRoot: string;
  pluginRoot?: string;
  installRoot?: string;
}

const TRUSTED_VARS = ['${CLAUDE_PLUGIN_ROOT}', '${CLAUDE_PROJECT_DIR}'];
const LAUNCHERS = new Set(['node', 'npx', 'tsx', 'bun', 'deno', 'python', 'python3']);

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

// Hook commands live under hooks.<event>[].hooks[].command in a settings or hooks file.
function hookEntries(config: Record<string, unknown>, source: string): CommandEntry[] {
  const entries: CommandEntry[] = [];
  for (const [event, groups] of Object.entries(asRecord(config.hooks))) {
    if (!Array.isArray(groups)) continue;
    for (const group of groups) {
      const hooks = asRecord(group).hooks;
      if (!Array.isArray(hooks)) continue;
      for (const hook of hooks) {
        const command = asRecord(hook).command;
        if (typeof command === 'string') entries.push({ source, name: `hook ${event}`, command });
      }
    }
  }
  return entries;
}

// MCP servers live under mcpServers.<name>.{command,args}; args are kept for the script path.
function mcpEntries(config: Record<string, unknown>, source: string): CommandEntry[] {
  const entries: CommandEntry[] = [];
  for (const [name, server] of Object.entries(asRecord(config.mcpServers))) {
    const { command, args } = asRecord(server);
    if (typeof command !== 'string') continue;
    const rest = Array.isArray(args) ? args.filter((a) => typeof a === 'string') : [];
    entries.push({ source, name: `mcp ${name}`, command: [quote(command), ...rest.map(quote)].join(' ') });
  }
  return entries;
}

function quote(token: string): string {
  return /\s/.test(token) ? `"${token}"` : token;
}

export function collectCommandEntries(config: unknown, source: string): CommandEntry[] {
  const record = asRecord(config);
  return [...hookEntries(record, source), ...mcpEntries(record, source)];
}

// Splits a command line into tokens, keeping quoted parts together.
function tokenize(command: string): string[] {
  const tokens = command.match(/--?[^=\s]+=(?:"[^"]*"|'[^']*'|\S+)|"[^"]*"|'[^']*'|\S+/g) ?? [];
  return tokens.map(unquoteToken);
}

// Drops quotes around a token, or around the value of a --flag=value token.
function unquoteToken(token: string): string {
  const flag = token.match(/^(--?[^=\s]+=)(["'])(.*)\2$/);
  if (flag) return flag[1] + flag[3];
  return token.replace(/^["']|["']$/g, '');
}

// The executable, plus the script when a launcher such as node runs one.
function pathCandidates(command: string): string[] {
  const [exe, ...rest] = tokenize(command);
  if (!exe) return [];
  const candidates = [exe];
  const launcher = path.basename(exe).replace(/\.exe$/i, '');
  // Flag values like -r ./x.js are paths too, so every token counts, not just the first.
  if (LAUNCHERS.has(launcher)) candidates.push(...rest.map((t) => t.replace(/^--?[^=]*=/, '')));
  return candidates.filter((t) => /[\\/]/.test(t));
}

function isInside(target: string, root: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  const escapes = rel === '..' || rel.startsWith('..' + path.sep);
  return !escapes && !path.isAbsolute(rel);
}

// A trusted variable must end at a separator and the rest must not climb with '..'.
function startsWithTrustedVar(candidate: string): boolean {
  return TRUSTED_VARS.some((variable) => {
    if (!candidate.startsWith(variable)) return false;
    const rest = candidate.slice(variable.length);
    if (rest !== '' && !/^[\\/]/.test(rest)) return false;
    return !rest.split(/[\\/]/).includes('..');
  });
}

// Returns an absolute path, or undefined when the candidate cannot be resolved.
function resolveCandidate(candidate: string, roots: CommandPathRoots): string | undefined {
  if (candidate.startsWith('~')) return path.join(os.homedir(), candidate.slice(1));
  if (candidate.startsWith('$') || candidate.startsWith('%')) return undefined;
  if (path.isAbsolute(candidate)) return candidate;
  return path.resolve(roots.projectRoot, candidate);
}

function isTrusted(candidate: string, roots: CommandPathRoots): boolean {
  if (startsWithTrustedVar(candidate)) return true;
  // A drive-letter or UNC path is foreign on Linux and macOS, so never trusted there.
  if (path.win32.isAbsolute(candidate) && !path.isAbsolute(candidate)) return false;
  const resolved = resolveCandidate(candidate, roots);
  if (resolved === undefined) return false;
  const trusted = [roots.projectRoot, roots.pluginRoot, roots.installRoot];
  return trusted.some((root) => root !== undefined && isInside(resolved, root));
}

export function checkCommandPaths(
  entries: CommandEntry[],
  roots: CommandPathRoots,
): CommandPathFinding[] {
  const findings: CommandPathFinding[] = [];
  for (const entry of entries) {
    for (const candidate of pathCandidates(entry.command)) {
      if (isTrusted(candidate, roots)) continue;
      findings.push({
        id: 'command-paths',
        severity: 'risk',
        message: `${entry.source}: ${entry.name} runs ${candidate}, outside the project and nativ install`,
        fix: 'Point it at a trusted location or remove it, then check who can write that path.',
      });
    }
  }
  if (findings.length > 0) return findings;
  return [{ id: 'command-paths', severity: 'ok', message: 'No command runs from an untrusted path', fix: '' }];
}

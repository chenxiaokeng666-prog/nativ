import {
  HUMAN_ONLY_COMMANDS, HUMAN_ONLY_OPTIONS, PM_ONLY_VERBS, callerOf, isSecretPath,
} from '../../modules/state/index.js';
import { isReadTool, readTargets, type HookDialect } from './dialect.js';

/** A pure verdict on one tool call; `null` means the static stage has no opinion. */
export type StaticVerdict =
  | { kind: 'deny'; reason: string }
  | { kind: 'ask'; reason: string }
  | { kind: 'allow' };

// Verbs only a person may run, on top of the shared human-only list.
export const EXTRA_HUMAN_COMMANDS = ['plan agree', 'release publish', 'eval rate'];
const EXTRA_HUMAN_OPTIONS = [{ command: 'migrate', flag: '--remove-old' }];

const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
const OPERATORS = /[;&|<>`$(){}\n\r]/;
const OPERATOR_SPLIT = /[;&|<>`$(){}\n\r]+/;
const NATIV_BIN = /^(nativ|nativ\.mjs|nativ\.cmd|nativ\.js)$/i;

// Files whose edit changes what later commands do; the owner decides.
const ASK_PATHS = [/(^|[\\/])\.git[\\/]config$/, /(^|[\\/])\.git[\\/]hooks[\\/]/];

const denyReason = (what: string): string =>
  `${what} is reserved for a person; an agent may not run it.`;

function words(segment: string): string[] {
  return segment
    .split(/\s+/)
    .map((w) => w.replace(/^['"]+|['"]+$/g, ''))
    .filter(Boolean);
}

const baseName = (w: string): string => w.split(/[\\/]/).pop() ?? w;

// The arguments after the nativ binary in one command segment, or null if it is not nativ.
function nativArgs(tokens: string[]): string[] | null {
  const at = tokens.findIndex((t) => NATIV_BIN.test(baseName(t)));
  return at < 0 ? null : tokens.slice(at + 1);
}

function startsWithWords(args: string[], verb: string): boolean {
  const want = verb.split(' ');
  const plain = args.filter((a) => !a.startsWith('-'));
  return want.every((w, i) => plain[i] === w);
}

function humanOnlyHit(args: string[]): string | null {
  for (const verb of [...HUMAN_ONLY_COMMANDS, ...EXTRA_HUMAN_COMMANDS]) {
    if (startsWithWords(args, verb)) return `nativ ${verb}`;
  }
  for (const o of [...HUMAN_ONLY_OPTIONS, ...EXTRA_HUMAN_OPTIONS]) {
    const flagged = args.some((a) => a === o.flag || a.startsWith(`${o.flag}=`));
    if (flagged && startsWithWords(args, o.command)) return `nativ ${o.command} ${o.flag}`;
  }
  return null;
}

// The PM-only verb a call runs, or null. Only the project manager may run these.
function pmOnlyHit(args: string[]): string | null {
  const verb = PM_ONLY_VERBS.find((v) => startsWithWords(args, v));
  return verb ? `nativ ${verb}` : null;
}

function isPmCaller(payload: Record<string, unknown>, dialect: HookDialect): boolean {
  return callerOf(payload, process.env, dialect) === 'pm';
}

function gitNativConfig(tokens: string[]): boolean {
  const at = tokens.findIndex((t) => baseName(t).toLowerCase().replace(/\.exe$/, '') === 'git');
  if (at < 0) return false;
  const rest = tokens.slice(at + 1);
  return rest.includes('config') && rest.some((t) => /^nativ\./i.test(t));
}

// Shell commands that print or copy a file; a secret path after one is a read.
const READ_VERBS = new Set([
  'cat', 'type', 'head', 'tail', 'less', 'more', 'get-content', 'gc', 'grep', 'egrep', 'fgrep',
  'rg', 'findstr', 'sls', 'select-string', 'cp', 'copy', 'copy-item', 'cpi',
]);
const SHELL_FLAGS = new Set(['-c', '-command', '-lc']);

// Splits on operators and whitespace outside quotes, so quoted text stays one token.
function shellSegments(command: string): string[][] {
  const segments: string[][] = [[]];
  let token = '';
  let quote = '';
  const flush = (): void => {
    if (token) segments[segments.length - 1].push(token);
    token = '';
  };
  for (const ch of command) {
    if (quote) {
      if (ch === quote) quote = '';
      else token += ch;
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (/\s/.test(ch) && !/[\n\r]/.test(ch)) flush();
    else if (ch === '<') flush(); // `cat < .env` still reads the file
    else if (OPERATORS.test(ch)) {
      flush();
      segments.push([]);
    } else token += ch;
  }
  flush();
  return segments;
}

function isSecretArg(arg: string): boolean {
  const value = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : arg;
  return [arg, value].some((a) => isSecretPath(a.replace(/\\/g, '/')));
}

function secretReadIn(tokens: string[]): string | null {
  const verbAt = tokens.findIndex((t) => READ_VERBS.has(baseName(t).toLowerCase().replace(/\.exe$/, '')));
  if (verbAt >= 0) {
    const hit = tokens.slice(verbAt + 1).find(isSecretArg);
    if (hit) return hit;
  }
  const nested = tokens.findIndex((t) => SHELL_FLAGS.has(t.toLowerCase()));
  const inner = nested >= 0 ? tokens[nested + 1] : undefined;
  return inner ? secretReadInCommand(inner) : null;
}

function secretReadInCommand(command: string): string | null {
  for (const tokens of shellSegments(command)) {
    const hit = secretReadIn(tokens);
    if (hit) return hit;
  }
  return null;
}

const secretReason = (target: string): string =>
  `${target} holds credentials. Agents never read secret files; ask the user.`;

function denyForCommand(command: string, pm: boolean): string | null {
  const secret = secretReadInCommand(command);
  if (secret) return secretReason(secret);
  for (const segment of command.split(OPERATOR_SPLIT)) {
    const tokens = words(segment);
    const args = nativArgs(tokens);
    const hit = args && humanOnlyHit(args);
    if (hit) return denyReason(hit);
    const pmHit = !pm && args && pmOnlyHit(args);
    if (pmHit) return `${pmHit} is reserved for the project manager; ask the PM to run it.`;
    if (gitNativConfig(tokens)) return 'Changing nativ settings in git config is reserved for a person.';
  }
  return null;
}

// One plain nativ call with no shell operators; anything compound gets no allow.
function isPlainNativCall(command: string): boolean {
  if (OPERATORS.test(command)) return false;
  const tokens = words(command);
  const first = baseName(tokens[0] ?? '');
  if (NATIV_BIN.test(first)) return true;
  return first.toLowerCase() === 'node' && NATIV_BIN.test(baseName(tokens[1] ?? ''));
}

function pathOf(input: Record<string, unknown>): string {
  const p = input.file_path ?? input.path;
  return typeof p === 'string' ? p : '';
}

/** Pure static stage: deny, ask or allow from the payload alone. No file reads. */
export function staticGuard(
  payload: Record<string, unknown>,
  dialect: HookDialect = 'claude',
): StaticVerdict | null {
  const tool = String(payload.tool_name ?? '');
  const raw = payload.tool_input;
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  if (SHELL_TOOLS.has(tool)) {
    const command = typeof input.command === 'string' ? input.command : '';
    const reason = denyForCommand(command, isPmCaller(payload, dialect));
    if (reason) return { kind: 'deny', reason };
    return isPlainNativCall(command) ? { kind: 'allow' } : null;
  }
  if (isReadTool(tool)) {
    const target = readTargets(input).find(isSecretArg);
    if (target) return { kind: 'deny', reason: secretReason(target) };
  }
  if (tool === 'Write' || tool === 'Edit' || tool === 'MultiEdit') {
    const target = pathOf(input);
    if (ASK_PATHS.some((re) => re.test(target))) {
      return { kind: 'ask', reason: 'This edit changes git settings or hooks; please confirm.' };
    }
  }
  return null;
}

// Raw payload text that could not be parsed: deny only if it mentions a denied verb.
const RAW_DENY = new RegExp(
  `nativ[^\\n]*\\b(${[...HUMAN_ONLY_COMMANDS, ...EXTRA_HUMAN_COMMANDS]
    .map((v) => v.replace(' ', '\\s+')).join('|')})\\b|--no-verify|--remove-old`,
  'i',
);

/** Fail-closed text check for a payload that is not valid JSON. */
export function rawDenyReason(raw: string): string | null {
  return RAW_DENY.test(raw) ? denyReason('That command') : null;
}

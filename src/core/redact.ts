import { MASK, loadEnvFiles } from '../db/env-parser.js';

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, MASK],
  // Connection strings: scheme://user:password@host keeps everything but the password.
  // The user may be empty (redis://:password@host) and raw passwords may contain '/'.
  [/\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@"']*:)[^\s@"']+@/gi, `$1${MASK}@`],
  // key=value / "key": "value" credentials, including prefixed and suffixed names such as DB_PASSWORD,
  // dbPassword or SECRET_KEY; contract field declarations such as "token": "string" stay readable.
  [/\b(\w*(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key)\w*["']?\s*[:=]\s*["']?)(?!(?:string|number|boolean|integer|object|array|null|true|false)\b)[^\s"'&,;]+/gi, `$1${MASK}`],
  [/\b(Bearer\s+)[A-Za-z0-9._~+/-]+=*/g, `$1${MASK}`],
  // JSON Web Tokens: header.payload.signature, each part base64url.
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, MASK],
  [/\bAIza[0-9A-Za-z_-]{35}\b/g, MASK],
  [/\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}/g, MASK],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/g, MASK],
  [/\bAKIA[0-9A-Z]{16}\b/g, MASK],
];

/**
 * Masks connection-string passwords, credential assignments and well-known key formats before
 * text leaves the machine. `extraSecrets` (e.g. the Gemini key itself) are masked verbatim.
 */
export function redactSecrets(text: string, extraSecrets: string[] = []): string {
  let out = text;
  for (const secret of extraSecrets) {
    if (secret && secret.length >= 8) out = out.split(secret).join(MASK);
  }
  for (const [pattern, replacement] of SECRET_PATTERNS) out = out.replace(pattern, replacement);
  return out;
}

// Same list as the env parser's example files; kept here so guards need no db import.
const EXAMPLE_ENV = new Set(['.env.example', '.env.sample', '.env.template', '.env.dist', '.env.defaults']);

export function isSecretPath(relPath: string): boolean {
  const lower = relPath.toLowerCase();
  const base = lower.split('/').pop() ?? lower;
  if (base === '.env' || (base.startsWith('.env.') && !EXAMPLE_ENV.has(base))) return true;
  if (/^\.(nativ|agentj)\/[^/]*\.local\.json$/.test(lower)) return true;
  return base.endsWith('.pem') || base.endsWith('.key');
}

const GENERIC_NAMES = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY'];
// Same names as the resolver's environment lookup.
const NATIV_NAMES = ['NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY'];

function valuesOf(names: string[], lookup: (n: string) => string | undefined): string[] {
  const keys: string[] = [];
  for (const name of names) {
    const value = (lookup(name) || '').trim();
    if (value) keys.push(value);
  }
  return keys;
}

// For local logs: never opens the credential store.
export function localSecretsToRedact(
  root: string,
  env: Record<string, string | undefined> = process.env,
): string[] {
  const files = loadEnvFiles(root);
  const nativ = valuesOf(NATIV_NAMES, (n) => env[n]);
  const generic = valuesOf(GENERIC_NAMES, (n) => files[n] || env[n]);
  return [...new Set([...nativ, ...generic])];
}

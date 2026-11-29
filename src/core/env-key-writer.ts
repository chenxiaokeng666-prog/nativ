import fs from 'node:fs';
import path from 'node:path';

const VARIABLES: Record<string, string> = {
  'claude-api': 'ANTHROPIC_API_KEY',
  'openai-api': 'OPENAI_API_KEY',
  'gemini-api': 'GEMINI_API_KEY',
};

export interface ApiKeyResult {
  variable: string;
  present: true;
}

// Errors never carry the value; only the provider id or a fixed reason.
function validate(value: unknown): asserts value is string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('INVALID_KEY_VALUE: value must be a non-empty string');
  }
  if (/[\r\n\0"'`\s]/.test(value)) {
    throw new Error('INVALID_KEY_VALUE: value has a forbidden character');
  }
}

function upsert(text: string, variable: string, value: string): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text === '' ? [] : text.split(/(?<=\n)/);
  const pattern = new RegExp(`^\s*(export\s+)?${variable}\s*=`);
  const entry = `${variable}=${value}`;
  const index = lines.findIndex((line) => pattern.test(line));
  if (index === -1) {
    if (lines.length > 0 && !lines[lines.length - 1].endsWith('\n')) {
      lines[lines.length - 1] += eol;
    }
    lines.push(entry + eol);
    return lines.join('');
  }
  const ending = /\r?\n$/.exec(lines[index])?.[0] ?? '';
  lines[index] = entry + ending;
  return lines.join('');
}

/** Writes the key and returns an undo that puts .env back exactly as it was. */
export function writeApiKeyUndoable(
  root: string,
  provider: string,
  value: string,
): { result: ApiKeyResult; undo: () => void } {
  const file = path.join(root, '.env');
  const existed = fs.existsSync(file);
  const before = existed ? fs.readFileSync(file) : null;
  const result = writeApiKey(root, provider, value);
  const undo = () => {
    if (before === null) fs.rmSync(file, { force: true });
    else fs.writeFileSync(file, before, { mode: 0o600 });
  };
  return { result, undo };
}

export function writeApiKey(root: string, provider: string, value: string): ApiKeyResult {
  const variable = Object.hasOwn(VARIABLES, provider) ? VARIABLES[provider] : undefined;
  if (!variable) throw new Error(`UNKNOWN_PROVIDER: ${String(provider).slice(0, 40)}`);
  validate(value);
  const file = path.join(root, '.env');
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, upsert(current, variable, value), { mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw new Error(`ENV_WRITE_FAILED: ${(err as NodeJS.ErrnoException).code ?? 'unknown'}`);
  }
  return { variable, present: true };
}

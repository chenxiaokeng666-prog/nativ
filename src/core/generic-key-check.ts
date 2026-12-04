import fs from 'node:fs';
import path from 'node:path';

/** Provider keys under their generic names: nativ ignores them, so we only report where they sit. */
export const GENERIC_KEY_NAMES = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY'];

export interface GenericKey {
  name: string;
  where: string;
}

// Values are read to test for empty and dropped at once.
function namesInEnvFile(file: string): Set<string> {
  const found = new Set<string>();
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = raw.match(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)$/);
    if (!match) continue;
    const value = match[2].trim().replace(/^(['"])(.*)\1$/, '$2').trim();
    if (value) found.add(match[1]);
  }
  return found;
}

export function findGenericKeys(root: string, env: NodeJS.ProcessEnv = process.env): GenericKey[] {
  const files = fs.readdirSync(root).filter((f) => f === '.env' || f.startsWith('.env.'))
    .filter((f) => f !== '.env.example')
    .filter((f) => fs.statSync(path.join(root, f)).isFile());
  const perFile = files.map((f) => ({ f, names: namesInEnvFile(path.join(root, f)) }));
  const result: GenericKey[] = [];
  for (const name of GENERIC_KEY_NAMES) {
    if ((env[name] ?? '').trim()) {
      result.push({ name, where: 'the environment' });
      continue;
    }
    const hit = perFile.find((p) => p.names.has(name));
    if (hit) result.push({ name, where: hit.f });
  }
  return result;
}

export function genericKeyMessage(keys: GenericKey[]): string {
  const parts = keys.map((k) => `${k.name} in ${k.where} is not used by nativ.`);
  return `${parts.join(' ')} Set nativ's own key with NATIV_ANTHROPIC_API_KEY, NATIV_OPENAI_API_KEY or NATIV_GEMINI_API_KEY.`;
}

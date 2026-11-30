// Classifies shell commands that would read the OS credential store or nativ API keys.
const REASON = "Reading the system credential store or nativ's API keys is reserved for nativ.";

const KEY_VAR = 'NATIV_[A-Z0-9_]*API_KEY';

const DENY_PATTERNS: RegExp[] = [
  /\bcmdkey(\.exe)?\s+\/list\b/,
  /\bpasswordvault\b/,
  /\bget-storedcredential\b/,
  /\bcredentialmanager\b/,
  /\bcredreadw?\b/,
  /\bsecurity(\s+-\S+)*\s+(find-generic-password|find-internet-password|dump-keychain)\b/,
  /\bsecret-tool\s+(lookup|search)\b/,
  new RegExp(String.raw`\$env:${KEY_VAR}`, 'i'),
  new RegExp(String.raw`\$\{env:${KEY_VAR}`, 'i'),
  new RegExp(String.raw`process\.env(\.|\[\s*['"])${KEY_VAR}`, 'i'),
  new RegExp(String.raw`\b(echo|printenv|printf|cat)\b.*${KEY_VAR}`, 'i'),
  new RegExp(String.raw`\b(get-childitem|gci|ls|dir|get-item)\b.*\benv:.*${KEY_VAR}`, 'i'),
];

// Bare env dumps list every variable, including the keys.
const DUMP_CMDS = 'env|printenv|set|export\\s+-p|(get-childitem|gci|dir|ls)\\s+env:';
const ENV_DUMP = new RegExp(`(^|[;&|(]\\s*)(${DUMP_CMDS})\\s*($|[;&|)>])`);

function normalize(command: string): string {
  return command
    .replace(/[`'"^]/g, (c) => (c === '`' ? c : ''))
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function credentialReadReason(command: string): string | null {
  const raw = command.replace(/\s+/g, ' ').trim();
  const plain = normalize(command);
  const hit = DENY_PATTERNS.some((p) => p.test(plain) || p.test(raw));
  if (hit) return REASON;
  if (ENV_DUMP.test(plain)) return REASON;
  return null;
}

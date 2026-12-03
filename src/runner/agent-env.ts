const NATIV_KEYS = ['NATIV_ANTHROPIC_API_KEY', 'NATIV_OPENAI_API_KEY', 'NATIV_GEMINI_API_KEY'];

const PROVIDER_KEYS = new Set([
  ...NATIV_KEYS,
  'ANTHROPIC_API_KEY',
  'OPENAI_API_KEY',
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'CODEX_API_KEY',
]);

/** Copy of the environment with provider keys removed, even when named explicitly. */
export function agentEnv(
  base: NodeJS.ProcessEnv,
  explicit?: Record<string, string | undefined>,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const source of [base, explicit ?? {}]) {
    for (const [key, value] of Object.entries(source)) {
      if (value === undefined) continue;
      if (PROVIDER_KEYS.has(key.toUpperCase())) continue;
      env[key] = value;
    }
  }
  return env;
}

/** Copy of the environment without nativ's own key variables, in any letter case. */
export function withoutNativKeys(base: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) {
    if (NATIV_KEYS.includes(key.toUpperCase())) continue;
    env[key] = value;
  }
  return env;
}

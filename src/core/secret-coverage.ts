// Flags credential-looking file names that the secret guard does not cover. Names only.
import { isSecretPath } from '../modules/state/index.js';

export interface SecretCoverageFinding {
  id: string;
  severity: 'warn' | 'risk';
  message: string;
  fix: string;
}

// Base names (lowercase) that look like credentials.
const NAME_PATTERNS: RegExp[] = [
  /^credentials.*\.json$/,
  /\.p12$/,
  /\.pfx$/,
  /^id_(rsa|dsa|ecdsa|ed25519)/,
  /\.keystore$/,
  /^\.npmrc$/,
  /^secrets?\./,
];

function baseName(relPath: string): string {
  const parts = relPath.replace(/\\/g, '/').split('/');
  return (parts.pop() ?? '').toLowerCase();
}

export function looksLikeCredential(relPath: string): boolean {
  const base = baseName(relPath);
  return NAME_PATTERNS.some((re) => re.test(base));
}

// The names come from `git ls-files --others --ignored --exclude-standard`.
export function checkSecretCoverage(names: string[]): SecretCoverageFinding[] {
  const findings: SecretCoverageFinding[] = [];
  for (const raw of names) {
    const rel = raw.replace(/\\/g, '/');
    if (!looksLikeCredential(rel) || isSecretPath(rel)) continue;
    findings.push({
      id: 'secret-coverage',
      severity: 'warn',
      message: `${rel} looks like a credential file but the secret guard does not cover it.`,
      fix: `Add a read deny rule for ${rel}, or keep the credential outside the project.`,
    });
  }
  return findings;
}

import { createHash } from 'node:crypto';

export interface FingerprintInput {
  kind: string;
  area?: string;
  role?: string;
  codes?: string[];
}

/** Keeps the first path segments so tasks in one folder share a fingerprint. */
export function areaOf(file: string): string {
  const parts = file.replace(/\\/g, '/').split('/').filter(Boolean);
  return parts.slice(0, Math.min(2, Math.max(parts.length - 1, 1))).join('/');
}

/** Same signal in the same area gives the same id; order of codes does not matter. */
export function fingerprint(input: FingerprintInput): string {
  const codes = [...new Set(input.codes ?? [])].sort();
  const text = [input.kind, input.area ?? '', input.role ?? '', codes.join(',')].join('|');
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

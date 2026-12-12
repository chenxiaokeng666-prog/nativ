import fs from 'node:fs';
import path from 'node:path';
import { resolveAssetDir } from '../modules/state/index.js';

/**
 * The installed package's version, read from package.json so `nativ --version`, the MCP server info and the
 * plugin can never disagree with what was published. The bundle ships package.json beside bin/.
 */
export function packageVersion(): string {
  const file = resolveAssetDir(import.meta.url, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8')) as { version?: unknown };
  if (typeof pkg.version === 'string' && pkg.version) return pkg.version;
  throw new Error(`No "version" field in ${path.resolve(file)}`);
}

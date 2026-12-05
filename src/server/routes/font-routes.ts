import fs from 'node:fs';
import path from 'node:path';
import type http from 'node:http';
import { fileURLToPath } from 'node:url';
import { HttpError } from '../http-utils.js';

const FONT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../data/fonts');
const FONT_FILES = new Set(['inter-latin-variable.woff2', 'jetbrains-mono-latin-variable.woff2']);
const FONT_PREFIX = '/fonts/';

/** True when the path belongs to the font route (any name, so unknown ones get a 404 here). */
export function isFontPath(pathname: string): boolean {
  return pathname.startsWith(FONT_PREFIX);
}

/** GET /fonts/<file>: only the two bundled names are served; the name is never joined from input. */
export function handleFont(req: http.IncomingMessage, res: http.ServerResponse, pathname: string): void {
  const name = pathname.slice(FONT_PREFIX.length);
  if (!FONT_FILES.has(name)) throw new HttpError(404, 'NOT_FOUND', 'Not found');
  if (req.method !== 'GET') throw new HttpError(405, 'METHOD_NOT_ALLOWED', `${req.method} not allowed on ${pathname}`);
  const file = path.join(FONT_DIR, name);
  let bytes: Buffer;
  try {
    bytes = fs.readFileSync(file);
  } catch (err) {
    throw new HttpError(500, 'FONT_MISSING', `Bundled font ${name} could not be read: ${(err as Error).message}`);
  }
  res.writeHead(200, {
    'Content-Type': 'font/woff2',
    'Content-Length': bytes.length,
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(bytes);
}

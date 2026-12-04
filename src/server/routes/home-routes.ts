import { loadSettings, writeSettings } from '../../core/settings/load.js';
import { HttpError } from '../http-utils.js';

export const HOME_TILES = ['agents', 'usage', 'first', 'milestone', 'spend', 'mix', 'feed', 'worktrees'];
const DEFAULT_TILES = HOME_TILES.filter((id) => id !== 'worktrees');
const DENSITIES = ['comfortable', 'compact'];

function homeView(root: string) {
  const { tiles, density } = loadSettings(root).studio.home;
  return { ok: true, tiles: tiles ?? DEFAULT_TILES, density };
}

/** GET /api/pipeline/studio/home. */
export function handleHome(root: string) {
  return homeView(root);
}

/** PUT /api/pipeline/studio/home: tiles and density only; the key check is in the caller. */
export function handleHomeSave(root: string, body: Record<string, unknown>) {
  const { tiles, density } = body;
  if (!Array.isArray(tiles) || !tiles.every((t) => typeof t === 'string')) {
    throw new HttpError(400, 'VALIDATION_ERROR', '"tiles" must be a list of tile ids');
  }
  const unknown = tiles.filter((t) => !HOME_TILES.includes(t));
  if (unknown.length > 0) {
    throw new HttpError(400, 'VALIDATION_ERROR', `Unknown tile ids: ${unknown.join(', ')}`);
  }
  if (typeof density !== 'string' || !DENSITIES.includes(density)) {
    throw new HttpError(400, 'VALIDATION_ERROR', '"density" must be comfortable or compact');
  }
  writeSettings(root, { studio: { home: { tiles: [...new Set(tiles)], density } } });
  return homeView(root);
}

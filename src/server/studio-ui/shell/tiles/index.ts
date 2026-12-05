import { agentRowScript } from './agent-row.js';
import { usageRingScript } from './usage-ring.js';
import { statTileScript } from './stat-tile.js';
import { progressTileScript } from './progress-tile.js';
import { feedRowScript } from './feed-row.js';
import { tileFrameScript } from './tile-frame.js';
import { chartsScript } from './charts.js';

// All shared tile renderers as one client script chunk.
export const tilesScript = [
  agentRowScript, usageRingScript, statTileScript, progressTileScript, feedRowScript, tileFrameScript,
  chartsScript,
].join('');

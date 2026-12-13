import { formatScript } from './format.js';
import { namesScript } from './names.js';
import { modelScript } from './model.js';
import { sidebarViewScript } from './sidebar-view.js';
import { paletteViewScript } from './palette-view.js';
import { detailViewScript } from './detail-view.js';
import { tilesScript } from './tiles/index.js';
import { rightScript } from './right/index.js';
import { controlsScript } from './controls.js';

// Everything that needs no DOM; the test harness runs exactly this in node:vm.
export const pureScript = [
  formatScript, namesScript, modelScript, sidebarViewScript, paletteViewScript, detailViewScript,
  tilesScript, controlsScript, rightScript,
].join('');

/** Runs a page script in its own function scope with the Studio API. */
export const wrapPage = (script: string): string => `  (function (Studio) {\n${script}\n  })(Studio);\n`;

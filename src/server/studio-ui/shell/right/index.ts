import { needsYouScript } from './needs-you.js';
import { reviewSummaryScript } from './review-summary.js';
import { messageAgentScript } from './message-agent.js';
import { panelMountScript, panelPureScript } from './panel.js';

// All shared right-panel renderers as one client script chunk.
export const rightScript = [needsYouScript, reviewSummaryScript, messageAgentScript, panelPureScript].join('');

// The panel mount reads the page state, so it runs after the painting scripts.
export const rightMountScript = panelMountScript;

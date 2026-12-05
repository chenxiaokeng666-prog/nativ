import { needsYouScript } from './needs-you.js';
import { needsRowsScript } from './needs-rows.js';
import { needsActionsScript } from './needs-actions.js';
import { reviewSummaryScript } from './review-summary.js';
import { messageAgentScript } from './message-agent.js';
import { messageLiveScript } from './message-live.js';
import { panelMountScript, panelPureScript } from './panel.js';

// All shared right-panel renderers as one client script chunk.
export const rightScript = [
  needsYouScript, needsRowsScript, needsActionsScript, reviewSummaryScript, messageAgentScript, panelPureScript
].join('');

// The panel mount reads the page state, so it runs after the painting scripts.
export const rightMountScript = messageLiveScript + panelMountScript;

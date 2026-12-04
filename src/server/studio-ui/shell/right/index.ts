import { needsYouScript } from './needs-you.js';
import { reviewSummaryScript } from './review-summary.js';
import { messageAgentScript } from './message-agent.js';

// All shared right-panel renderers as one client script chunk.
export const rightScript = [needsYouScript, reviewSummaryScript, messageAgentScript].join('');

import type { PageModule } from '../types.js';
import { ICON_PATHS } from '../../shell/icons.js';
import { transcriptCss } from './styles.js';
import { transcriptScript } from './script.js';

// Opened from an agent or a task, so it has no sidebar or palette entry.
export const transcriptPage: PageModule = {
  id: 'transcripts',
  group: 'now',
  nav: false,
  label: 'Transcript',
  icon: ICON_PATHS.team,
  css: transcriptCss,
  script: transcriptScript,
};

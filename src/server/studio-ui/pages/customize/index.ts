import type { PageModule } from '../types.js';
import { ICON_PATHS } from '../../shell/icons.js';
import { customizeCss } from './styles.js';
import { customizeScript } from './script.js';

// Opened from Home, so it has no sidebar or palette entry.
export const customizePage: PageModule = {
  id: 'customize',
  group: 'now',
  nav: false,
  label: 'Customize home',
  icon: ICON_PATHS.team,
  css: customizeCss,
  script: customizeScript,
};

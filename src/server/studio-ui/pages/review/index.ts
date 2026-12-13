import type { PageModule } from '../types.js';
import { ICON_PATHS } from '../../shell/icons.js';
import { reviewScript } from './script.js';
import { reviewCss } from './styles.js';

export const reviewPage: PageModule = {
  id: 'review',
  group: 'now',
  label: 'Review',
  icon: ICON_PATHS.review,
  css: reviewCss,
  script: reviewScript,
};

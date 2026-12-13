import type { PageModule } from '../types.js';
import { ICON_PATHS } from '../../shell/icons.js';
import { modelsCss } from './styles.js';
import { modelsScript } from './script.js';

export const modelsPage: PageModule = {
  id: 'models',
  group: 'system',
  label: 'Models & providers',
  icon: ICON_PATHS.team,
  css: modelsCss,
  script: modelsScript,
};

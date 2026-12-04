import type { PageModule } from '../types.js';
import { ICON_PATHS } from '../../shell/icons.js';
import { agentsCss } from './styles.js';
import { agentsScript } from './script.js';

export const agentsPage: PageModule = {
  id: 'agents',
  group: 'now',
  label: 'Agents',
  icon: ICON_PATHS.team,
  css: agentsCss,
  script: agentsScript,
};

import type { PageModule } from '../types.js';
import { scorecardCss } from './styles.js';
import { scorecardScript } from './script.js';

// Phosphor Regular chart-bar, inner paths for a 256-unit box.
const CHART_BAR =
  '<path d="M224,200h-8V40a8,8,0,0,0-8-8H152a8,8,0,0,0-8,8V80H96a8,8,0,0,0-8,8v40H48a8,8,0,0,0-8,' +
  '8v64H32a8,8,0,0,0,0,16H224a8,8,0,0,0,0-16ZM160,48h40V200H160ZM104,96h40V200H104ZM56,144H88v56H56Z"/>';

export const scorecardPage: PageModule = {
  id: 'scorecard',
  group: 'system',
  label: 'Scorecard',
  icon: CHART_BAR,
  css: scorecardCss,
  script: scorecardScript,
};

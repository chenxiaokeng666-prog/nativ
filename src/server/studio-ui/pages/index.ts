import type { PageModule } from './types.js';
import { homePage } from './home/index.js';
import { activityPage } from './activity/index.js';
import { reviewPage } from './review/index.js';
import { tasksPage } from './tasks/index.js';
import { flowPage } from './flow/index.js';
import { agentsPage } from './agents/index.js';
import { worktreesPage } from './worktrees/index.js';
import { benchmarksPage } from './benchmarks/index.js';
import { databasePage } from './database/index.js';
import { modelsPage } from './models/index.js';
import { scorecardPage } from './scorecard/index.js';
import { transcriptPage } from './transcript/index.js';
import { customizePage } from './customize/index.js';

// Order here is the order of the sidebar and the palette.
export const pages: PageModule[] = [
  homePage,
  activityPage,
  reviewPage,
  tasksPage,
  flowPage,
  agentsPage,
  worktreesPage,
  benchmarksPage,
  modelsPage,
  scorecardPage,
  databasePage,
  transcriptPage,
  customizePage,
];

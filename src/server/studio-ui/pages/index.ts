import type { PageModule } from './types.js';
import { homePage } from './home/index.js';
import { reviewPage } from './review/index.js';
import { tasksPage } from './tasks/index.js';
import { flowPage } from './flow/index.js';
import { agentsPage } from './agents/index.js';
import { worktreesPage } from './worktrees/index.js';
import { benchmarksPage } from './benchmarks/index.js';
import { databasePage } from './database/index.js';
import { modelsPage } from './models/index.js';
import { transcriptPage } from './transcript/index.js';
import { customizePage } from './customize/index.js';

/** Sidebar entry: the label shown, a ui.line icon name and the place in the sidebar. */
export interface SidebarFact {
  label: string;
  icon: string;
  order: number;
}

/** A page module plus the route facts the shell reads. */
export interface PageRecord {
  page: PageModule;
  /** Hash that opens the page. */
  route: string;
  /** Old hashes that now lead to this page. */
  aliases?: string[];
  /** Absent means the page is not listed in the sidebar. */
  sidebar?: SidebarFact;
  /** Sub-views inside the page. Declared only; the page script keeps its own copy. */
  tabs?: string[];
  // homeTile and visualHash have no reader in the shell today, so no data is declared for them.
  homeTile?: string;
  visualHash?: string;
}

// Order here is the order of the palette and of Studio.order; the sidebar sorts by its own order.
export const pageRecords: PageRecord[] = [
  { page: homePage, route: 'home', sidebar: { label: 'Mission Control', icon: 'board', order: 1 } },
  { page: reviewPage, route: 'review', sidebar: { label: 'Review', icon: 'check', order: 4 } },
  { page: tasksPage, route: 'tasks', tabs: ['board', 'flow', 'worktrees'],
    sidebar: { label: 'Tasks', icon: 'tasks', order: 3 } },
  { page: flowPage, route: 'flow' },
  { page: agentsPage, route: 'agents', aliases: ['team'],
    sidebar: { label: 'Agents', icon: 'team', order: 2 } },
  { page: worktreesPage, route: 'worktrees' },
  { page: benchmarksPage, route: 'benchmarks', aliases: ['scorecard'],
    sidebar: { label: 'Benchmarks', icon: 'chart', order: 5 } },
  { page: modelsPage, route: 'models',
    sidebar: { label: 'Models & providers', icon: 'chip', order: 7 } },
  { page: databasePage, route: 'database' },
  { page: transcriptPage, route: 'transcripts', aliases: ['activity'],
    sidebar: { label: 'Transcripts', icon: 'chat', order: 6 } },
  { page: customizePage, route: 'customize' },
];

export const pages: PageModule[] = pageRecords.map((r) => r.page);

/** One sidebar entry: page id, the label shown, and a ui.line icon name. */
export interface SidebarItem {
  id: string;
  label: string;
  icon: string;
}

export function sidebarItemsOf(records: PageRecord[]): SidebarItem[] {
  return records
    .filter((r) => r.sidebar)
    .sort((a, b) => a.sidebar!.order - b.sidebar!.order)
    .map((r) => ({ id: r.page.id, label: r.sidebar!.label, icon: r.sidebar!.icon }));
}

// Pages that no longer exist; their old hashes open Home.
export const removedPageRedirects: Record<string, string> = {
  flow: 'home',
  worktrees: 'home',
};

/** Old hash to the page that replaced it, from page aliases plus the removed-page redirects. */
export function movedHashesOf(records: PageRecord[]): Record<string, string> {
  const moved: Record<string, string> = {};
  for (const r of records) {
    for (const alias of r.aliases ?? []) moved[alias] = r.page.id;
  }
  return { ...moved, ...removedPageRedirects };
}

export const sidebarItems: SidebarItem[] = sidebarItemsOf(pageRecords);
export const movedHashes: Record<string, string> = movedHashesOf(pageRecords);

/** A single-quoted browser string literal; throws on characters that would break the script. */
export function jsStr(value: string): string {
  if (/['\\\n\r`$<]/.test(value)) throw new Error(`Unsafe value for a browser script: ${value}`);
  return `'${value}'`;
}

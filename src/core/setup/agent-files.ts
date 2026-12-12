import fs from 'node:fs';
import path from 'node:path';
import { AGENT_FILES, stampManaged, managedState } from './types.js';
import type { ManagedState } from './types.js';
import { renderAgentTemplate } from './template-planner.js';
import type { SettingsRole, RoleSetting } from '../../modules/settings/index.js';

export interface AgentFilePlan {
  rel: string;
  file: string;
  /** Null when the template is missing from this nativ install. */
  next: string | null;
  existing: string | null;
  state: ManagedState | null;
}

function readText(file: string): string | null {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

export function readManagedHistory(templatesDir: string): Record<string, string[]> {
  const text = readText(path.join(templatesDir, 'managed-history.json'));
  return text === null ? {} : (JSON.parse(text) as Record<string, string[]>);
}

/** One renderer for setup and doctor: the current template and the state of the local copy. */
export function planAgentFiles(
  root: string,
  templatesDir: string,
  roles: Record<SettingsRole, RoleSetting>,
): AgentFilePlan[] {
  const history = readManagedHistory(templatesDir);
  return AGENT_FILES.map((file) => {
    const rel = `.claude/agents/${file}`;
    const existing = readText(path.join(root, rel));
    const template = readText(path.join(templatesDir, 'claude-agents', file));
    if (template === null) return { rel, file, next: null, existing, state: null };
    const role = roles[file.replace(/\.md$/, '') as SettingsRole];
    const next = stampManaged(renderAgentTemplate(template, role));
    const key = 'claude-agents/' + file;
    const state = existing === null ? null : managedState(existing, history[key] ?? []);
    return { rel, file, next, existing, state };
  });
}

/** Local managed agent files that are untouched but older than the current template. */
export function staleAgentFiles(plans: AgentFilePlan[]): string[] {
  return plans
    .filter((p) => p.existing !== null && p.next !== null && p.existing !== p.next)
    .filter((p) => p.state === 'pristine')
    .map((p) => p.rel);
}

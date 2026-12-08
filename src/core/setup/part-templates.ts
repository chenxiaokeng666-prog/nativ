// Template files each optional part owns; turning a part on writes only the missing ones.
import fs from 'node:fs';
import path from 'node:path';
import { detectProject, resolveState, statePath, type StateName } from '../../modules/state/index.js';
import { getTemplatesDir } from './setup-planner.js';
import { stampManaged } from './types.js';
import { installTasteBundle, readStateTemplate, seedUiSpecs } from './project-seed.js';

const ROLE_GUIDES = ['architect.md', 'documenter.md'];

function writeContract(root: string, name: StateName, fill: (text: string) => string): void {
  const target = statePath(resolveState(root), name);
  if (fs.existsSync(target)) return;
  const text = readStateTemplate(getTemplatesDir(), root, name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, fill(text), 'utf8');
}

function writeContracts(root: string): void {
  const info = detectProject(root);
  const engine = info.databaseOrm !== 'None detected' ? info.databaseOrm : 'PostgreSQL';
  const stamp = new Date().toISOString();
  const common = (t: string) => t
    .replace(/\{\{PROJECT_NAME\}\}/g, info.projectName)
    .replace(/\{\{TIMESTAMP\}\}/g, stamp);
  writeContract(root, 'dbSchema', (t) => common(t).replace(/\{\{DETECTED_DATABASE_ENGINE\}\}/g, engine));
  writeContract(root, 'apiContracts', common);
}

function writeDesign(root: string): void {
  const templates = getTemplatesDir();
  seedUiSpecs(templates, root);
  installTasteBundle(templates, root);
}

function writeRoles(root: string): void {
  const src = path.join(getTemplatesDir(), 'dot-ai', 'subagents');
  const destDir = statePath(resolveState(root), 'subagentsDir');
  fs.mkdirSync(destDir, { recursive: true });
  for (const file of ROLE_GUIDES) {
    const dest = path.join(destDir, file);
    if (fs.existsSync(dest)) continue;
    fs.writeFileSync(dest, stampManaged(fs.readFileSync(path.join(src, file), 'utf8')), 'utf8');
  }
}

const WRITERS: Record<string, (root: string) => void> = {
  contracts: writeContracts,
  design: writeDesign,
  roles: writeRoles,
};

/** Writes the part's missing template files; parts without templates write nothing. */
export function writePartTemplates(root: string, id: string): void {
  WRITERS[id]?.(root);
}

// nativ parts [list|on <part>|off <part>]: show or change the optional parts of a project.
import fs from 'node:fs';
import path from 'node:path';
import { loadSettings, writeSettings, enabledParts, isPartId, PART_IDS, type PartId } from '../modules/settings/index.js';
import { initProject } from '../tools/init.js';
import { resolveState } from '../modules/state/index.js';

export interface PartsOptions {
  json?: boolean;
}

export interface PartsReport {
  on: PartId[];
  off: PartId[];
}

// Parts whose files come from the init templates.
const TEMPLATE_PARTS: readonly PartId[] = ['contracts', 'design', 'style', 'roles'];

export function partsReport(root: string): PartsReport {
  const on = enabledParts(loadSettings(root).parts);
  return { on, off: PART_IDS.filter((id) => !on.includes(id)) };
}

// Init skips files that exist, so this only adds what is missing.
function writeMissingTemplates(root: string, id: PartId): void {
  if (!TEMPLATE_PARTS.includes(id)) return;
  if (!fs.existsSync(resolveState(root).stateDir)) return;
  initProject(root, {});
}

function fail(message: string): void {
  console.error(message);
  process.exitCode = 1;
}

function printReport(report: PartsReport, options: PartsOptions): void {
  if (options.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  console.log(`Parts on: ${report.on.join(', ') || 'none'}`);
  console.log(`Parts off: ${report.off.join(', ') || 'none'}`);
}

export function runParts(
  action = 'list',
  part?: string,
  dir?: string,
  options: PartsOptions = {},
): PartsReport | undefined {
  const root = path.resolve(dir || process.cwd());
  if (action === 'list') {
    const report = partsReport(root);
    printReport(report, options);
    return report;
  }
  if (action !== 'on' && action !== 'off') {
    return void fail(`Unknown action "${action}". Use list, on <part> or off <part>.`);
  }
  if (!isPartId(part)) {
    return void fail(`Unknown part "${part ?? ''}". Parts: ${PART_IDS.join(', ')}. The core cannot be changed.`);
  }
  const current = enabledParts(loadSettings(root).parts);
  const next = action === 'on' ? [...current, part] : current.filter((id) => id !== part);
  writeSettings(root, { parts: PART_IDS.filter((id) => next.includes(id)) });
  if (action === 'on') writeMissingTemplates(root, part);
  const report = partsReport(root);
  printReport(report, options);
  return report;
}

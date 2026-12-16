import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { detectProject } from '../scanner/detector.js';
import { applySetup, getTemplatesDir, planTemplateFile, type AssetChange } from '../core/setup-assets.js';
import { resolveSetupClis } from '../core/setup/types.js';
import { printSetupResult } from './setup.js';
import { hasClaudeProjectFiles } from '../tools/doctor-checks.js';
import { fillJsonTemplate } from '../tools/init.js';
import { runValidate } from './validate.js';
import { resolveState, describeStatePath } from '../modules/state/index.js';
import { codeStylePath, seedContract } from '../modules/contracts/index.js';
import {
  readStateTemplate, seedUiSpecs, subagentGuideTargets, syncTasteBundle, writeSubagentGuide,
} from '../modules/setup/index.js';

export interface UpdateOptions {
  /** Also replace directive and role-guide files that were edited by hand. */
  force?: boolean;
  gitVisibility?: 'hidden' | 'shared';
  /** CLIs named with --cli; their hooks are installed even when the binary is not found. */
  cli?: string[];
  /** Binary check used to find installed CLIs; no detection when omitted. */
  detectBinary?: (binary: string) => boolean;
}

const ICON: Record<string, string> = { created: '+', updated: '~', unchanged: '=', skipped: '!' };

function printChange(change: AssetChange): void {
  const paint = change.action === 'created' ? pc.green : change.action === 'updated' ? pc.cyan : change.action === 'skipped' ? pc.yellow : pc.dim;
  const verb = change.action === 'skipped' ? 'kept' : change.action;
  console.log(paint(`  ${ICON[change.action]} ${change.path}`) + pc.dim(`  ${verb}${change.detail ? `: ${change.detail}` : ''}`));
}

/**
 * `nativ update`: brings a project up to the current templates without destroying its own work.
 *
 * - Directives (CLAUDE.md, GEMINI.md) and role guides (.ai/subagents/) are refreshed only when nativ wrote them
 *   and nobody edited them; anything edited is kept and reported. `--force` replaces those too.
 * - AGENTS.md, .claude/agents/, settings and the MCP entry follow the same merge rules as `nativ setup`,
 *   keeping the command already configured.
 * - Contracts, the plan and the project context are never touched. Missing contracts are backfilled.
 */
export async function runUpdate(targetDirArg?: string, options: UpdateOptions = {}) {
  const targetDir = path.resolve(targetDirArg || process.cwd());
  const templatesDir = getTemplatesDir();
  const loc = resolveState(targetDir);
  const aiDir = loc.stateDir;

  console.log(pc.bold(pc.cyan(`\nnativ update: synchronizing directives and agents in ${targetDir}\n`)));

  if (!fs.existsSync(aiDir)) {
    console.error(pc.red(`✖ No nativ state found at: ${aiDir}`));
    console.log(pc.yellow('Run `nativ init` first to scaffold the initial environment.\n'));
    process.exitCode = 1;
    return;
  }

  const clis = resolveSetupClis(options.cli, options.detectBinary);
  const projectInfo = detectProject(targetDir);
  const timestamp = new Date().toISOString();

  // 1. Directives and role guides: refresh what nativ wrote, keep what a person edited
  type Derived = { rel: string; template: string; dest: string; key: string; write?: (c: string) => void };
  // Claude project files are refreshed only where the project already has them.
  const projectFiles = hasClaudeProjectFiles(targetDir);
  const claudeDirective: Derived[] = projectFiles ? [
    { rel: 'CLAUDE.md', template: path.join(templatesDir, 'CLAUDE.md'), dest: path.join(targetDir, 'CLAUDE.md'), key: 'CLAUDE.md' },
  ] : [];
  const derived: Derived[] = [
    ...claudeDirective,
    { rel: 'GEMINI.md', template: path.join(templatesDir, 'GEMINI.md'), dest: path.join(targetDir, 'GEMINI.md'), key: 'GEMINI.md' },
  ];
  for (const g of subagentGuideTargets(templatesDir, targetDir)) {
    const write = (content: string) => writeSubagentGuide(targetDir, g.file, content);
    derived.push({ rel: g.rel, template: g.template, dest: g.dest, key: `subagents/${g.file}`, write });
  }

  console.log(pc.bold('Directives and role guides'));
  let kept = 0;
  for (const item of derived) {
    if (!fs.existsSync(item.template)) continue;
    const existing = fs.existsSync(item.dest) ? fs.readFileSync(item.dest, 'utf8') : null;
    const plan = planTemplateFile(existing, fs.readFileSync(item.template, 'utf8'), item.key, options.force === true);
    if (plan.content !== undefined && item.write) {
      item.write(plan.content);
    } else if (plan.content !== undefined) {
      fs.mkdirSync(path.dirname(item.dest), { recursive: true });
      fs.writeFileSync(item.dest, plan.content, 'utf8');
    }
    if (plan.action === 'skipped') kept++;
    printChange({ path: item.rel, action: plan.action, detail: plan.detail });
  }

  console.log(pc.bold('\nDesign bundle'));
  kept += syncTasteBundle(templatesDir, targetDir, printChange, options.force);

  // 2. Everything `nativ setup` manages: AGENTS.md, .claude/agents/, settings, MCP server
  console.log(pc.bold('\nClaude Code configuration'));
  const setup = applySetup(targetDir, { force: options.force, gitVisibility: options.gitVisibility, clis, projectFiles });
  printSetupResult(setup);

  // 3. Backfill missing core contracts safely (NEVER overwrite existing project state)
  console.log(pc.bold('\nContracts'));
  const engine = projectInfo.databaseOrm !== 'None detected' ? projectInfo.databaseOrm : 'PostgreSQL';
  const values = {
    PROJECT_NAME: projectInfo.projectName,
    TIMESTAMP: timestamp,
    DETECTED_DATABASE_ENGINE: engine,
  };
  const apiTemplate = readStateTemplate(templatesDir, targetDir, 'apiContracts');
  const apiContent = fillJsonTemplate(apiTemplate, values);
  if (seedContract(targetDir, 'api_contracts', apiContent)) {
    console.log(pc.green(`✔ Added missing contract: ${describeStatePath(loc, 'apiContracts')}`));
  } else {
    console.log(pc.dim(`  • Preserved existing ${describeStatePath(loc, 'apiContracts')}`));
  }

  const dbTemplate = readStateTemplate(templatesDir, targetDir, 'dbSchema');
  const dbContent = fillJsonTemplate(dbTemplate, values);
  if (seedContract(targetDir, 'db_schema', dbContent)) {
    console.log(pc.green(`✔ Added missing contract: ${describeStatePath(loc, 'dbSchema')}`));
  } else {
    console.log(pc.dim(`  • Preserved existing ${describeStatePath(loc, 'dbSchema')}`));
  }

  if (seedUiSpecs(templatesDir, targetDir)) {
    console.log(pc.green(`✔ Added missing spec: ${describeStatePath(loc, 'uiSpecs')}`));
  } else {
    console.log(pc.dim(`  • Preserved existing ${describeStatePath(loc, 'uiSpecs')}`));
  }

  console.log(pc.dim(`  • Preserved existing ${describeStatePath(loc, 'plan')} (active milestones intact)`));
  console.log(pc.dim(`  • Preserved existing ${describeStatePath(loc, 'context')} (project context intact)`));

  if (!fs.existsSync(codeStylePath(targetDir))) {
    console.log(pc.dim("  • Run nativ style scan to record this project's code style."));
  }

  if (kept > 0) {
    console.log(pc.yellow(`\n! ${kept} file(s) were kept because they were edited by hand. Compare them with the templates in the nativ package, or run \`nativ update --force\` to replace them.`));
  }
  console.log(pc.bold(pc.green('\n✨ Framework sync complete! Verifying updated project...\n')));
  await runValidate(targetDir);
}

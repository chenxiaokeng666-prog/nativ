import fs from 'node:fs';
import path from 'node:path';
import { resolveAssetDir } from '../modules/state/index.js';
import pc from 'picocolors';
import {
  detectProject, buildContextContent, bootstrapState, resolveState,
} from '../modules/state/index.js';
import {
  applySetup, resolveSetupClis, stampManaged, ensureSubagentsDir, installTasteBundle, readStateTemplate,
  seedContext, seedSubagentGuides, seedUiSpecs,
} from '../modules/setup/index.js';
import type { SetupResult } from '../modules/setup/index.js';
import { writeSettings } from '../modules/settings/index.js';
import { planStore } from '../modules/plan/index.js';
import {
  DESIGN_PROFILES, scanStyle, isCodebase, listStyleSources, seedContract,
} from '../modules/contracts/index.js';
import type { CodeStyleFile } from '../modules/guards/index.js';

type Say = (line: string) => void;

export interface InitOptions {
  force?: boolean;
  design?: string;
  gitVisibility?: 'hidden' | 'shared';
  cli?: string[];
  /** Also write the Claude project files the plugin now delivers. */
  projectFiles?: boolean;
  /** Core parts only: empty plan, no contracts or guides, `parts: []`. */
  lite?: boolean;
  /** Keep state in the project (.ai/) instead of the external state folder. */
  legacyState?: boolean;
  newId?: boolean;
  adopt?: boolean;
  /** The typed project id that --adopt needs. */
  confirm?: string;
  detectBinary?: (binary: string) => boolean;
}

export interface InitRun {
  /** Lines for stderr, printed before `lines`. */
  errors: string[];
  lines: string[];
  failed: boolean;
}

const ICON: Record<string, string> = { created: '+', updated: '~', unchanged: '=', skipped: '!' };

/** The lines that describe what setup changed. */
export function setupResultLines(result: SetupResult): string[] {
  const paint = (action: string, text: string) =>
    action === 'created' ? pc.green(text)
      : action === 'updated' ? pc.cyan(text)
      : action === 'skipped' ? pc.yellow(text)
      : pc.dim(text);
  const lines: string[] = [];
  for (const change of result.changes) {
    const created = change.action === 'created' || change.action === 'updated';
    const verb = result.dryRun && created ? `would be ${change.action}` : change.action;
    const detail = change.detail ? `: ${change.detail}` : '';
    lines.push(paint(change.action, `  ${ICON[change.action]} ${change.path}`) + pc.dim(`  ${verb}${detail}`));
  }
  for (const warning of result.warnings) lines.push(pc.yellow(`\n⚠ ${warning}`));
  return lines;
}

export function mixedTraits(style: CodeStyleFile): string[] {
  const out: string[] = [];
  for (const [lang, map] of Object.entries(style.project)) {
    for (const [trait, e] of Object.entries(map ?? {})) {
      if (e.value === 'mixed') out.push(`${lang}.${trait}`);
    }
  }
  return out;
}

function getTemplatesDir(): string {
  return resolveAssetDir(import.meta.url, 'templates');
}

// Scans an existing git codebase; returns the rules still pending. Never throws.
function scanCodeStyle(say: Say, targetDir: string): string[] {
  try {
    const sources = listStyleSources(targetDir);
    if (!sources.available) {
      say(pc.dim(`- Code style scan skipped: ${sources.reason}`));
      return [];
    }
    if (!isCodebase(sources.files)) return [];
    const result = scanStyle(targetDir);
    const style = result.style;
    if (!style) {
      say(pc.dim(`- Code style scan skipped: ${result.reason}`));
      return [];
    }
    const tools = [...new Set(style.formatters.map((f) => f.tool))];
    const parts = [...style.languages, ...tools, `${mixedTraits(style).length} mixed traits`];
    say(pc.green(`✔ Code style: ${parts.join(', ')}`));
    return style.decisions.filter((d) => d.status === 'pending').map((d) => d.rule);
  } catch (err) {
    say(pc.yellow(`! Code style scan failed: ${(err as Error).message}`));
    return [];
  }
}

interface LiteSeed {
  templatesDir: string;
  targetDir: string;
  projectInfo: { projectName: string; verificationCommand: string };
  timestamp: string;
  force?: boolean;
}

// Lite: an empty plan and `parts: []`; contracts and guides come later with `nativ parts on`.
function seedLite(say: Say, seed: LiteSeed): void {
  const template = readStateTemplate(seed.templatesDir, seed.targetDir, 'plan')
    .replace(/\{\{PROJECT_NAME\}\}/g, seed.projectInfo.projectName)
    .replace(/\{\{TIMESTAMP\}\}/g, seed.timestamp)
    .replace(/\{\{VERIFICATION_COMMAND\}\}/g, seed.projectInfo.verificationCommand);
  const plan = { ...JSON.parse(template), milestones: [] };
  const content = JSON.stringify(plan, null, 2) + '\n';
  if (planStore.seedPlan(seed.targetDir, content, { overwrite: seed.force })) {
    say(pc.green('✔ Created an empty master plan'));
  }
  writeSettings(seed.targetDir, { parts: [] });
  say(pc.green('✔ Lite mode: core only (parts: none). Add more with: nativ parts on <part>'));
}

/** Scaffolds the .ai/ workflow; returns the report lines and prints nothing. */
export function initProject(targetDirArg?: string, options: InitOptions = {}): InitRun {
  const lines: string[] = [];
  const say: Say = (line) => lines.push(line);
  if (options.design !== undefined && !(DESIGN_PROFILES as readonly string[]).includes(options.design)) {
    const list = DESIGN_PROFILES.join(', ');
    const message = pc.red(`✖ Unknown design profile "${options.design}". Use one of: ${list}`);
    return { errors: [message], lines, failed: true };
  }
  const targetDir = path.resolve(targetDirArg || process.cwd());
  const templatesDir = getTemplatesDir();

  say(pc.bold(pc.cyan('\nNativ: Initializing Multi-Tier Pipeline...')));
  say(pc.dim(`Target directory: ${targetDir}`));

  // 1. Run scanner
  say(pc.yellow('Scanning repository structure & tech stack...'));
  const projectInfo = detectProject(targetDir);

  say(pc.green(`✔ Identified: ${pc.bold(projectInfo.projectName)} (${pc.cyan(projectInfo.repositoryType)})`));
  say(pc.dim('  ├─ Workspace Topology: ') + pc.white(projectInfo.repositoryType));
  if (projectInfo.monorepoWorkspaces.length > 0) {
    say(pc.dim('  │  └─ Workspaces: ') + pc.white(projectInfo.monorepoWorkspaces.join(', ')));
  }
  say(pc.dim('  ├─ Runtime & Language: ') + pc.white(projectInfo.runtime));
  say(pc.dim('  ├─ Framework: ') + pc.white(projectInfo.framework));
  const ormDisplay = projectInfo.detectedOrmConfig
    ? `${projectInfo.databaseOrm} (${projectInfo.detectedOrmConfig})`
    : projectInfo.databaseOrm;
  say(pc.dim('  ├─ Database & ORM: ') + pc.white(ormDisplay));
  if (projectInfo.ecosystemManifests.length > 0) {
    say(pc.dim('  ├─ Manifests Scanned: ') + pc.dim(projectInfo.ecosystemManifests.join(', ')));
  }
  say(pc.dim('  └─ Verification Gate: ') + pc.cyan(projectInfo.verificationCommand));
  say('');

  // 2. Create the external state first, unless the user asks for the legacy layout
  if (!options.legacyState) {
    try {
      bootstrapState({ root: targetDir, newId: options.newId, adopt: options.adopt, confirm: options.confirm });
    } catch (err) {
      const hint = 'Use --legacy-state to keep state in the project instead.';
      return { errors: [pc.red(`✖ ${(err as Error).message} ${hint}`)], lines, failed: true };
    }
  }
  const where = resolveState(targetDir).stateDir;
  say(pc.dim(`State directory: ${where}`));
  ensureSubagentsDir(targetDir);

  const timestamp = new Date().toISOString();

  // 3. Write .ai/context.md
  const build = (template: string) => buildContextContent(template, projectInfo);
  if (seedContext(templatesDir, targetDir, build, options.force)) {
    say(pc.green('✔ Created context.md'));
  } else {
    say(pc.dim('- Skipped existing context.md'));
  }

  const full = !options.lite;
  if (options.lite) {
    const seed = { templatesDir, targetDir, projectInfo, timestamp, force: options.force };
    seedLite(say, seed);
  }

  // 4. Write .ai/db_schema.json
  const engine = projectInfo.databaseOrm !== 'None detected' ? projectInfo.databaseOrm : 'PostgreSQL';
  const dbContent = readStateTemplate(templatesDir, targetDir, 'dbSchema')
    .replace(/\{\{PROJECT_NAME\}\}/g, projectInfo.projectName)
    .replace(/\{\{TIMESTAMP\}\}/g, timestamp)
    .replace(/\{\{DETECTED_DATABASE_ENGINE\}\}/g, engine);
  if (full && seedContract(targetDir, 'db_schema', dbContent, { overwrite: options.force })) {
    say(pc.green('✔ Created db_schema.json')); // nativ-allow-state-literal: display text
  }

  // 5. Write .ai/api_contracts.json
  const apiContent = readStateTemplate(templatesDir, targetDir, 'apiContracts')
    .replace(/\{\{PROJECT_NAME\}\}/g, projectInfo.projectName)
    .replace(/\{\{TIMESTAMP\}\}/g, timestamp);
  if (full && seedContract(targetDir, 'api_contracts', apiContent, { overwrite: options.force })) {
    say(pc.green('✔ Created api_contracts.json')); // nativ-allow-state-literal: display text
  }

  // 6. Write .ai/ui_specs.md
  if (full && seedUiSpecs(templatesDir, targetDir, { design: options.design, overwrite: options.force })) {
    say(pc.green('✔ Created ui_specs.md')); // nativ-allow-state-literal: display text
  }
  if (full) {
    const tasteShown = installTasteBundle(templatesDir, targetDir, options.force);
    say(pc.green(`✔ Installed design bundle ${tasteShown}/`));
  }

  // 7. Write .ai/master_plan.json
  const planContent = readStateTemplate(templatesDir, targetDir, 'plan')
    .replace(/\{\{PROJECT_NAME\}\}/g, projectInfo.projectName)
    .replace(/\{\{TIMESTAMP\}\}/g, timestamp)
    .replace(/\{\{VERIFICATION_COMMAND\}\}/g, projectInfo.verificationCommand);
  if (full && planStore.seedPlan(targetDir, planContent, { overwrite: options.force })) {
    say(pc.green('✔ Created master_plan.json')); // nativ-allow-state-literal: display text
  }

  // 7. Write Sub-agent specifications
  const guides = full ? seedSubagentGuides(templatesDir, targetDir, options.force) : [];
  for (const file of guides) {
    say(pc.green(`✔ Created subagents/${file}`));
  }

  // 8. Write root CLAUDE.md
  const claudeSrc = path.join(templatesDir, 'CLAUDE.md');
  const claudeDest = path.join(targetDir, 'CLAUDE.md');
  if (options.projectFiles && fs.existsSync(claudeSrc) && (!fs.existsSync(claudeDest) || options.force)) {
    fs.writeFileSync(claudeDest, stampManaged(fs.readFileSync(claudeSrc, 'utf8')), 'utf8');
    say(pc.green('✔ Created CLAUDE.md (Project Manager Directive)'));
  }

  // 9. Write root GEMINI.md
  const geminiSrc = path.join(templatesDir, 'GEMINI.md');
  const geminiDest = path.join(targetDir, 'GEMINI.md');
  if (full && fs.existsSync(geminiSrc) && (!fs.existsSync(geminiDest) || options.force)) {
    fs.writeFileSync(geminiDest, stampManaged(fs.readFileSync(geminiSrc, 'utf8')), 'utf8');
    say(pc.green('✔ Created GEMINI.md (optional Gemini/Antigravity architect adapter)'));
  }

  // 10. Claude Code configuration: MCP server, hooks, permissions, agents, AGENTS.md. Merges; never overwrites.
  say(pc.yellow('Configuring Claude Code (MCP server, hooks, agents)...'));
  const clis = resolveSetupClis(options.cli, options.detectBinary);
  const setup = applySetup(targetDir, {
    gitVisibility: options.gitVisibility, clis, projectFiles: options.projectFiles,
  });
  for (const line of setupResultLines(setup)) say(line);

  const pendingRules = scanCodeStyle(say, targetDir);

  say(pc.bold(pc.cyan('\n✨ Pipeline Scaffolding Completed Successfully!\n')));
  say(pc.bold('Next Steps:'));
  say(pc.white(` 1. Run ${pc.green('claude')} in this directory and ask the ${pc.magenta('architect')} agent to ` +
    `design your contracts (database, API, UI). You approve each step.`));
  say(pc.white(` 2. The architect writes ${pc.cyan('db_schema.json')}, ` + // nativ-allow-state-literal: display text
    `${pc.cyan('api_contracts.json')}, ${pc.cyan('ui_specs.md')}, ` + // nativ-allow-state-literal
    `and ${pc.cyan('master_plan.json')} ` + // nativ-allow-state-literal
    `in ${pc.cyan(where)}.`));
  say(pc.white(` 3. Ask Claude to run ${pc.green('nativ task next')} and delegate each task to a ` +
    `${pc.magenta('worker')} agent; use ${pc.magenta('verifier')} for an independent check.`));
  say(pc.white(` On existing code, ask for the ${pc.magenta('explorer')} agent first: it maps the code for the ` +
    `architect. The ${pc.magenta('researcher')} looks things up; the ${pc.magenta('documenter')} updates docs after ` +
      `a milestone.`));
  for (const rule of pendingRules) {
    const cmd = `nativ style decide ${rule} --follow nativ|codebase`;
    say(pc.white(` Decide code style rule ${pc.cyan(rule)}: ${pc.green(cmd)}`));
  }
  say(pc.dim(` Run ${pc.white('nativ doctor')} any time, and after updating Claude Code, to confirm the integration ` +
    `is intact.\n`));
  return { errors: [], lines, failed: false };
}

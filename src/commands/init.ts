import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import pc from 'picocolors';
import { detectProject } from '../scanner/detector.js';
import { buildContextContent } from '../scanner/context-builder.js';
import { printSetupResult } from './setup.js';
import { applySetup } from '../core/setup/setup-planner.js';
import { resolveSetupClis } from '../core/setup/types.js';
import { stampManaged } from '../core/setup-assets.js';
import { DESIGN_PROFILES } from '../core/design-rules.js';
import { scanStyle } from '../core/style/style-scan.js';
import { isCodebase, listStyleSources } from '../core/style/style-sources.js';
import { mixedTraits } from './style.js';
import { resolveState, statePath, type StateLocation, type StateName } from '../modules/state/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getTemplatesDir(): string {
  // In dist/commands/init.js -> ../../templates
  const candidate = path.resolve(__dirname, '../../templates');
  if (fs.existsSync(candidate)) return candidate;
  // Fallback for direct development: src/../templates
  return path.resolve(__dirname, '../templates');
}

// Template file that mirrors a state name.
function templateFor(templatesDir: string, loc: StateLocation, name: StateName): string {
  return path.join(templatesDir, 'dot-ai', path.basename(statePath(loc, name)));
}

// Forward-slash path of a state location, relative to the project, for display.
function shownPath(root: string, abs: string): string {
  return path.relative(root, abs).split(path.sep).join('/');
}

// Sets the Profile line, and the Digest line for taste profiles, in the ui_specs template.
function applyDesignProfile(spec: string, profile: string, tasteRel: string): string {
  let out = spec.replace(/^(- \*\*Profile:\*\*).*$/m, `$1 ${profile}`);
  if (profile.startsWith('taste-')) {
    const digest = `${tasteRel}/${profile.slice('taste-'.length)}/DIGEST.md`;
    out = out.replace(/^(- \*\*Digest:\*\*).*$/m, `$1 ${digest}`);
  }
  return out;
}

function listBundle(dir: string, base = dir, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) listBundle(full, base, out);
    else out.push(path.relative(base, full));
  }
  return out;
}

function installTasteBundle(templatesDir: string, loc: StateLocation, force?: boolean) {
  const tasteDir = statePath(loc, 'tasteDir');
  const src = path.join(templatesDir, 'design', 'taste');
  const manifestPath = path.join(tasteDir, '.manifest.json');
  let manifest: Record<string, string> = {};
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch { /* none yet */ }
  for (const rel of listBundle(src)) {
    const dest = path.join(tasteDir, rel);
    if (fs.existsSync(dest) && !force) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(src, rel), dest);
    const text = fs.readFileSync(dest, 'utf8').replace(/\r/g, '');
    manifest[rel.split(path.sep).join('/')] = createHash('sha256').update(text).digest('hex');
  }
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(pc.green(`✔ Installed design bundle ${shownPath(loc.projectRoot, tasteDir)}/`));
}

// Scans an existing git codebase; returns the rules still pending. Never throws.
function scanCodeStyle(targetDir: string): string[] {
  try {
    const sources = listStyleSources(targetDir);
    if (!sources.available) {
      console.log(pc.dim(`- Code style scan skipped: ${sources.reason}`));
      return [];
    }
    if (!isCodebase(sources.files)) return [];
    const result = scanStyle(targetDir);
    const style = result.style;
    if (!style) {
      console.log(pc.dim(`- Code style scan skipped: ${result.reason}`));
      return [];
    }
    const tools = [...new Set(style.formatters.map((f) => f.tool))];
    const parts = [...style.languages, ...tools, `${mixedTraits(style).length} mixed traits`];
    console.log(pc.green(`✔ Code style: ${parts.join(', ')}`));
    return style.decisions.filter((d) => d.status === 'pending').map((d) => d.rule);
  } catch (err) {
    console.log(pc.yellow(`! Code style scan failed: ${(err as Error).message}`));
    return [];
  }
}

export async function runInit(
  targetDirArg?: string,
  options: { force?: boolean; design?: string; gitVisibility?: 'hidden' | 'shared';
    cli?: string[]; detectBinary?: (binary: string) => boolean } = {},
) {
  if (options.design !== undefined && !(DESIGN_PROFILES as readonly string[]).includes(options.design)) {
    const list = DESIGN_PROFILES.join(', ');
    console.error(pc.red(`✖ Unknown design profile "${options.design}". Use one of: ${list}`));
    process.exitCode = 1;
    return;
  }
  const targetDir = path.resolve(targetDirArg || process.cwd());
  const templatesDir = getTemplatesDir();

  console.log(pc.bold(pc.cyan('\nNativ: Initializing Multi-Tier Pipeline...')));
  console.log(pc.dim(`Target directory: ${targetDir}`));

  // 1. Run scanner
  console.log(pc.yellow('Scanning repository structure & tech stack...'));
  const projectInfo = detectProject(targetDir);

  console.log(pc.green(`✔ Identified: ${pc.bold(projectInfo.projectName)} (${pc.cyan(projectInfo.repositoryType)})`));
  console.log(pc.dim('  ├─ Workspace Topology: ') + pc.white(projectInfo.repositoryType));
  if (projectInfo.monorepoWorkspaces.length > 0) {
    console.log(pc.dim('  │  └─ Workspaces: ') + pc.white(projectInfo.monorepoWorkspaces.join(', ')));
  }
  console.log(pc.dim('  ├─ Runtime & Language: ') + pc.white(projectInfo.runtime));
  console.log(pc.dim('  ├─ Framework: ') + pc.white(projectInfo.framework));
  const ormDisplay = projectInfo.detectedOrmConfig
    ? `${projectInfo.databaseOrm} (${projectInfo.detectedOrmConfig})`
    : projectInfo.databaseOrm;
  console.log(pc.dim('  ├─ Database & ORM: ') + pc.white(ormDisplay));
  if (projectInfo.ecosystemManifests.length > 0) {
    console.log(pc.dim('  ├─ Manifests Scanned: ') + pc.dim(projectInfo.ecosystemManifests.join(', ')));
  }
  console.log(pc.dim('  └─ Verification Gate: ') + pc.cyan(projectInfo.verificationCommand));
  console.log();

  // 2. Prepare directories
  const loc = resolveState(targetDir);
  const subagentsDir = statePath(loc, 'subagentsDir');
  fs.mkdirSync(subagentsDir, { recursive: true });

  const timestamp = new Date().toISOString();

  // 3. Write .ai/context.md
  const contextTemplate = fs.readFileSync(templateFor(templatesDir, loc, 'context'), 'utf8');
  const contextContent = buildContextContent(contextTemplate, projectInfo);
  const contextPath = statePath(loc, 'context');
  if (!fs.existsSync(contextPath) || options.force) {
    fs.writeFileSync(contextPath, contextContent, 'utf8');
    console.log(pc.green('✔ Created .ai/context.md'));
  } else {
    console.log(pc.dim('- Skipped existing .ai/context.md'));
  }

  // 4. Write .ai/db_schema.json
  const dbTemplate = fs.readFileSync(templateFor(templatesDir, loc, 'dbSchema'), 'utf8');
  const dbContent = dbTemplate
    .replace(/\{\{PROJECT_NAME\}\}/g, projectInfo.projectName)
    .replace(/\{\{TIMESTAMP\}\}/g, timestamp)
    .replace(/\{\{DETECTED_DATABASE_ENGINE\}\}/g, projectInfo.databaseOrm !== 'None detected' ? projectInfo.databaseOrm : 'PostgreSQL');
  const dbPath = statePath(loc, 'dbSchema');
  if (!fs.existsSync(dbPath) || options.force) {
    fs.writeFileSync(dbPath, dbContent, 'utf8');
    console.log(pc.green('✔ Created .ai/db_schema.json'));
  }

  // 5. Write .ai/api_contracts.json
  const apiTemplate = fs.readFileSync(templateFor(templatesDir, loc, 'apiContracts'), 'utf8');
  const apiContent = apiTemplate
    .replace(/\{\{PROJECT_NAME\}\}/g, projectInfo.projectName)
    .replace(/\{\{TIMESTAMP\}\}/g, timestamp);
  const apiPath = statePath(loc, 'apiContracts');
  if (!fs.existsSync(apiPath) || options.force) {
    fs.writeFileSync(apiPath, apiContent, 'utf8');
    console.log(pc.green('✔ Created .ai/api_contracts.json'));
  }

  // 6. Write .ai/ui_specs.md
  const uiTemplate = fs.readFileSync(templateFor(templatesDir, loc, 'uiSpecs'), 'utf8');
  const uiPath = statePath(loc, 'uiSpecs');
  if (!fs.existsSync(uiPath) || options.force) {
    const uiContent = options.design ? applyDesignProfile(uiTemplate, options.design, shownPath(targetDir, statePath(loc, 'tasteDir'))) : uiTemplate;
    fs.writeFileSync(uiPath, uiContent, 'utf8');
    console.log(pc.green('✔ Created .ai/ui_specs.md'));
  }
  installTasteBundle(templatesDir, loc, options.force);

  // 7. Write .ai/master_plan.json
  const planTemplate = fs.readFileSync(templateFor(templatesDir, loc, 'plan'), 'utf8');
  const planContent = planTemplate
    .replace(/\{\{PROJECT_NAME\}\}/g, projectInfo.projectName)
    .replace(/\{\{TIMESTAMP\}\}/g, timestamp)
    .replace(/\{\{VERIFICATION_COMMAND\}\}/g, projectInfo.verificationCommand);
  const planPath = statePath(loc, 'plan');
  if (!fs.existsSync(planPath) || options.force) {
    fs.writeFileSync(planPath, planContent, 'utf8');
    console.log(pc.green('✔ Created .ai/master_plan.json'));
  }

  // 7. Write Sub-agent specifications
  const guidesDir = path.join(templatesDir, 'dot-ai/subagents');
  const subagentFiles = fs.existsSync(guidesDir) ? fs.readdirSync(guidesDir).filter((f) => f.endsWith('.md')).sort() : [];
  for (const file of subagentFiles) {
    const src = path.join(templatesDir, 'dot-ai/subagents', file);
    const dest = path.join(subagentsDir, file);
    if (fs.existsSync(src) && (!fs.existsSync(dest) || options.force)) {
      // Stamped so a later `nativ update` can tell an untouched guide from one a person edited.
      fs.writeFileSync(dest, stampManaged(fs.readFileSync(src, 'utf8')), 'utf8');
      console.log(pc.green(`✔ Created .ai/subagents/${file}`));
    }
  }

  // 8. Write root CLAUDE.md
  const claudeSrc = path.join(templatesDir, 'CLAUDE.md');
  const claudeDest = path.join(targetDir, 'CLAUDE.md');
  if (fs.existsSync(claudeSrc) && (!fs.existsSync(claudeDest) || options.force)) {
    fs.writeFileSync(claudeDest, stampManaged(fs.readFileSync(claudeSrc, 'utf8')), 'utf8');
    console.log(pc.green('✔ Created CLAUDE.md (Project Manager Directive)'));
  }

  // 9. Write root GEMINI.md
  const geminiSrc = path.join(templatesDir, 'GEMINI.md');
  const geminiDest = path.join(targetDir, 'GEMINI.md');
  if (fs.existsSync(geminiSrc) && (!fs.existsSync(geminiDest) || options.force)) {
    fs.writeFileSync(geminiDest, stampManaged(fs.readFileSync(geminiSrc, 'utf8')), 'utf8');
    console.log(pc.green('✔ Created GEMINI.md (optional Gemini/Antigravity architect adapter)'));
  }

  // 10. Claude Code configuration: MCP server, hooks, permissions, agents, AGENTS.md. Merges; never overwrites.
  console.log(pc.yellow('Configuring Claude Code (MCP server, hooks, agents)...'));
  const clis = resolveSetupClis(options.cli, options.detectBinary);
  const setup = applySetup(targetDir, { gitVisibility: options.gitVisibility, clis });
  printSetupResult(setup);

  const pendingRules = scanCodeStyle(targetDir);

  console.log(pc.bold(pc.cyan('\n✨ Pipeline Scaffolding Completed Successfully!\n')));
  console.log(pc.bold('Next Steps:'));
  console.log(pc.white(` 1. Run ${pc.green('claude')} in this directory and ask the ${pc.magenta('architect')} agent to design your contracts (database, API, UI). You approve each step.`));
  console.log(pc.white(` 2. The architect writes ${pc.cyan('.ai/db_schema.json')}, ${pc.cyan('.ai/api_contracts.json')}, ${pc.cyan('.ai/ui_specs.md')}, and ${pc.cyan('.ai/master_plan.json')}.`));
  console.log(pc.white(` 3. Ask Claude to run ${pc.green('nativ task next')} and delegate each task to a ${pc.magenta('worker')} agent; use ${pc.magenta('verifier')} for an independent check.`));
  console.log(pc.white(` On existing code, ask for the ${pc.magenta('explorer')} agent first: it maps the code for the architect. The ${pc.magenta('researcher')} looks things up; the ${pc.magenta('documenter')} updates docs after a milestone.`));
  for (const rule of pendingRules) {
    const cmd = `nativ style decide ${rule} --follow nativ|codebase`;
    console.log(pc.white(` Decide code style rule ${pc.cyan(rule)}: ${pc.green(cmd)}`));
  }
  console.log(pc.dim(` Run ${pc.white('nativ doctor')} any time, and after updating Claude Code, to confirm the integration is intact.\n`));
}

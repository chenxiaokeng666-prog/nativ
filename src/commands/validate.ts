import fs from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import { resolveSpecSlices } from '../core/spec-slices.js';
import { loadCodeStyle, codeStylePath } from '../core/style/style-store.js';
import { isDocPath } from '../core/doc-paths.js';
import { checkTask } from '../core/plan-check.js';
import { isSettled } from '../core/plan-status.js';
import { resolveState, statePath, type StateName } from '../modules/state/index.js';

// Task ids live in each milestone's tasks and in the archived stub list.
function taskIdsOf(m: any): Array<[string, string]> {
  const live = Array.isArray(m?.tasks) ? m.tasks.map((t: any) => t?.id) : [];
  const stubs = Array.isArray(m?.archived?.taskIds) ? m.archived.taskIds : [];
  return [...live, ...stubs].filter((id) => typeof id === 'string').map((id) => [id, String(m.id)]);
}

// Prints an error per id held by more than one entry; returns true if any.
function reportDuplicates(kind: string, pairs: Array<[string, string]>): boolean {
  const homes = new Map<string, string[]>();
  for (const [id, where] of pairs) homes.set(id, [...(homes.get(id) ?? []), where]);
  let found = false;
  for (const [id, where] of homes) {
    if (where.length < 2) continue;
    found = true;
    console.log(pc.red(`  ✖ Duplicate ${kind} id ${id} in ${where.join(', ')}`));
  }
  return found;
}

// A documenter task may target only doc paths; prints one error per offending file.
function checkDocumenterTargets(milestones: any[]): boolean {
  let found = false;
  for (const t of milestones.flatMap((m) => (Array.isArray(m?.tasks) ? m.tasks : []))) {
    if (t?.assignedSubagent !== 'documenter' || !Array.isArray(t.targetFiles)) continue;
    for (const file of t.targetFiles.filter((f: string) => !isDocPath(f))) {
      console.log(pc.red(`  ✖ Documenter task ${t.id} targets a non-doc path: ${file}`));
      found = true;
    }
  }
  return found;
}

function checkDuplicateIds(milestones: any[]): boolean {
  const taskPairs = milestones.flatMap((m) => taskIdsOf(m));
  const milestonePairs = milestones.flatMap((m, i): Array<[string, string]> =>
    typeof m?.id === 'string' ? [[m.id, `position ${i + 1}`]] : [],
  );
  const taskDup = reportDuplicates('task', taskPairs);
  const milestoneDup = reportDuplicates('milestone', milestonePairs);
  return taskDup || milestoneDup;
}

// Strict mode: lists every plan check finding per open task; true if any.
function reportPlanCheck(plan: any, root: string): boolean {
  let found = false;
  for (const m of plan.milestones) {
    for (const t of Array.isArray(m?.tasks) ? m.tasks : []) {
      if (isSettled(t)) continue;
      for (const f of checkTask(plan, t, root)) {
        console.log(pc.red(`  ✖ ${f.taskId} [${f.rule}] ${f.message}`));
        found = true;
      }
    }
  }
  return found;
}

export async function runValidate(targetDirArg?: string, options: { strict?: boolean } = {}) {
  const targetDir = path.resolve(targetDirArg || process.cwd());
  console.log(pc.bold(pc.cyan(`\n🔍 Validating AI Agent Workflow Contracts in: ${targetDir}\n`)));

  let hasErrors = false;
  const loc = resolveState(targetDir);
  // Project-relative path of a state name, with forward slashes for display.
  const rel = (name: StateName, ...more: string[]) =>
    path.relative(targetDir, path.join(statePath(loc, name), ...more)).split(path.sep).join('/');

  function checkFile(relPath: string, isJson = false) {
    const fullPath = path.join(targetDir, relPath);
    if (!fs.existsSync(fullPath)) {
      console.log(pc.red(`  ✖ Missing: ${relPath}`));
      hasErrors = true;
      return null;
    }
    const content = fs.readFileSync(fullPath, 'utf8');
    if (content.trim().length === 0) {
      console.log(pc.yellow(`  ⚠ Empty file: ${relPath}`));
      return null;
    }
    if (isJson) {
      try {
        const parsed = JSON.parse(content);
        console.log(pc.green(`  ✔ Valid JSON: ${relPath}`));
        return parsed;
      } catch (err: any) {
        console.log(pc.red(`  ✖ Malformed JSON in ${relPath}: ${err.message}`));
        hasErrors = true;
        return null;
      }
    }
    console.log(pc.green(`  ✔ Present: ${relPath}`));
    return content;
  }

  function checkArchive(m: any): boolean {
    const archiveRel = rel('archiveDir', `${m.id}.json`);
    let saved: any;
    try {
      saved = JSON.parse(fs.readFileSync(path.join(targetDir, archiveRel), 'utf8'));
    } catch (err: any) {
      console.log(pc.red(`  ✖ Archive file of ${m.id} is missing or unreadable: ${archiveRel} (${err.message})`));
      return false;
    }
    const ids = Array.isArray(saved?.tasks) ? saved.tasks.map((t: any) => t.id) : null;
    if (saved?.id !== m.id || JSON.stringify(ids) !== JSON.stringify(m.archived.taskIds)) {
      console.log(pc.red(`  ✖ ${archiveRel} does not match the archived stub of ${m.id}`));
      return false;
    }
    console.log(pc.green(`  ✔ Archive matches: ${archiveRel}`));
    return true;
  }

  // Directives tell agents how to work; they are guidance, not contracts, and GEMINI.md is only an optional adapter guide.
  console.log(pc.bold('1. Directives:'));
  const directives = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md'].filter((f) => fs.existsSync(path.join(targetDir, f)));
  for (const file of directives) checkFile(file);
  if (!directives.length) {
    console.log(pc.yellow('  ⚠ No directive file (AGENTS.md, CLAUDE.md). Agents will not be told the workflow; run `nativ setup` to add them.'));
  }

  console.log(pc.bold('\n2. Core Specification Contracts:'));
  checkFile(rel('context'));
  checkFile(rel('dbSchema'), true);
  checkFile(rel('apiContracts'), true);
  checkFile(rel('uiSpecs'));
  const plan = checkFile(rel('plan'), true);

  if (plan) {
    if (!Array.isArray(plan.milestones)) {
      console.log(pc.red(`  ✖ ${rel('plan')} missing \`milestones\` array`));
      hasErrors = true;
    }
  }

  if (plan && Array.isArray(plan.milestones)) {
    const specWarnings: string[] = [];
    for (const m of plan.milestones) {
      for (const t of Array.isArray(m?.tasks) ? m.tasks : []) {
        if (!Array.isArray(t?.specRefs) || !t.specRefs.length) continue;
        for (const w of resolveSpecSlices(targetDir, t.specRefs).warnings) specWarnings.push(`${t.id}: ${w}`);
      }
    }
    for (const w of specWarnings) console.log(pc.yellow(`  ⚠ ${w}`));
  }

  if (plan && Array.isArray(plan.milestones)) {
    if (checkDuplicateIds(plan.milestones)) hasErrors = true;
    if (checkDocumenterTargets(plan.milestones)) hasErrors = true;
    for (const m of plan.milestones) {
      if (m?.archived && !checkArchive(m)) hasErrors = true;
    }
  }

  if (options.strict && plan && Array.isArray(plan.milestones)) {
    console.log(pc.bold('\nPlan check (strict):'));
    if (reportPlanCheck(plan, targetDir)) hasErrors = true;
    else console.log(pc.green('  ✔ No plan check findings'));
  }

  const escalationPath = statePath(loc, 'escalations');
  if (fs.existsSync(escalationPath)) {
    const escData = checkFile(rel('escalations'), true);
    if (escData && !Array.isArray(escData.escalations)) {
      console.log(pc.red(`  ✖ ${rel('escalations')} missing \`escalations\` array`));
      hasErrors = true;
    }
  }

  if (fs.existsSync(codeStylePath(targetDir))) {
    const { problems } = loadCodeStyle(targetDir);
    if (!problems.length) console.log(pc.green(`  ✔ Valid code style: ${rel('codeStyle')}`));
    for (const p of problems) console.log(pc.red(`  ✖ ${rel('codeStyle')}: ${p}`));
    if (problems.length) hasErrors = true;
  }

  console.log(pc.bold('\n3. Sub-agent Profiles:'));
  console.log(pc.dim('  Core Units:'));
  checkFile(rel('subagentsDir', 'database.md'));
  checkFile(rel('subagentsDir', 'backend.md'));
  checkFile(rel('subagentsDir', 'frontend.md'));
  checkFile(rel('subagentsDir', 'qa-tester.md'));

  console.log(pc.dim('  Specialized Units:'));
  const specializedProfiles = [
    'architect.md',
    'flutter-developer.md',
    'devops-agent.md',
    'security-auditor.md',
    'db-migration.md',
  ];
  for (const profile of specializedProfiles) {
    const profileRel = rel('subagentsDir', profile);
    if (fs.existsSync(path.join(targetDir, profileRel))) {
      checkFile(profileRel);
    }
  }

  if (hasErrors) {
    console.log(pc.bold(pc.red('\n✖ Workflow contracts validation failed with errors.')));
    process.exitCode = 1;
  } else {
    console.log(pc.bold(pc.green('\n✔ All contracts and specifications are valid and orchestration-ready!\n')));
  }
}

import path from 'node:path';
import type { SubagentType } from '../../scanner/types.js';
import { resolveState, statePath } from './state-paths.js';
import type { StateName } from './state-names.js';

// Project-relative state path with forward slashes, for prompts and messages.
export function stateRel(name: StateName, root?: string): string {
  const loc = resolveState(root);
  return path.relative(loc.projectRoot, statePath(loc, name)).split(path.sep).join('/');
}

export function getRoleGuide(assignedSubagent: SubagentType): string {
  const normalized = assignedSubagent
    .replace(/-agent$/, '')
    .replace(/^qa$/, 'qa-tester');

  const fileMap: Record<string, string> = {
    backend: 'backend.md',
    frontend: 'frontend.md',
    database: 'database.md',
    'qa-tester': 'qa-tester.md',
    'flutter-developer': 'flutter-developer.md',
    'devops-agent': 'devops-agent.md',
    'security-auditor': 'security-auditor.md',
    'db-migration': 'db-migration.md',
    documenter: 'documenter.md',
  };

  const filename = fileMap[assignedSubagent] || fileMap[normalized] || `${normalized}.md`;
  return `${stateRel('subagentsDir')}/${filename}`;
}

export function getRecommendedContractSlice(assignedSubagent: SubagentType): string {
  const sub = assignedSubagent.toLowerCase();
  if (sub.includes('frontend') || sub.includes('flutter')) {
    return '.ai/ui_specs.md + .ai/api_contracts.json';
  }
  if (sub.includes('backend')) {
    return '.ai/api_contracts.json + .ai/db_schema.json';
  }
  if (sub.includes('database') || sub.includes('db-migration')) {
    return stateRel('dbSchema');
  }
  if (sub.includes('devops')) {
    return stateRel('context');
  }
  if (sub.includes('security')) {
    return 'targetFiles + dependency manifests + .ai/context.md';
  }
  if (sub.includes('qa')) {
    return 'targetFiles + .ai/api_contracts.json';
  }
  if (sub.includes('documenter')) {
    return "the milestone's tasks (`nativ task show`) and the docs in your target files";
  }
  return stateRel('context');
}

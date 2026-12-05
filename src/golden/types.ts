// Types for golden fixtures: small tasks used to measure how agents behave.

export type FixtureKind = 'task' | 'research';

export const FIXTURE_ROLES = [
  'backend', 'frontend', 'documenter', 'researcher', 'qa-tester', 'database',
] as const;
export type FixtureRole = typeof FIXTURE_ROLES[number];

export const FIXTURE_COMPLEXITIES = ['simple', 'standard', 'complex'] as const;
export type FixtureComplexity = typeof FIXTURE_COMPLEXITIES[number];

export interface FixtureTask {
  title: string;
  description: string;
  assignedSubagent: string;
  targetFiles: string[];
  complexity: FixtureComplexity;
  verificationCommand: string;
  acceptanceCriteria: string[];
}

export interface Fixture {
  id: string;
  title: string;
  role: FixtureRole;
  kind: FixtureKind;
  trials: number;
  task: FixtureTask;
  // Commands run inside the sandbox after the hidden folder is copied in.
  hidden: string[];
  // Absolute folders of the fixture parts.
  dir: string;
  repoDir: string;
  hiddenDir: string;
  solutionDir: string;
}

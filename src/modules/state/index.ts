// Public surface of the state module: re-exports only, no logic.
export * from '../../core/lock-manager.js';
export * from '../../core/root-resolver.js';
export * from '../../core/doc-paths.js';
export * from '../../core/redact.js';
export * from '../../core/env-files.js';
export * from '../../core/roles.js';
export * from '../../scanner/context-builder.js';
export * from '../../scanner/detector.js';
export * from '../../scanner/types.js';
export * from './state-names.js';
export * from './state-paths.js';
export * from './state-home.js';
export * from './command-policy.js';
export { resolvePerson } from '../../core/identity.js';
export { resolveGitHead } from '../../core/git-head.js';
export * from './role-guides.js';
export * from './project-id.js';
export * from './project-registry.js';

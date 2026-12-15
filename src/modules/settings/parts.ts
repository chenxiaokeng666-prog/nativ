// Optional parts of nativ. The core is always on and is not listed here.
export const PART_IDS = [
  'contracts', 'db', 'studio', 'queue', 'roles', 'review', 'design', 'style', 'evals',
] as const;
export type PartId = (typeof PART_IDS)[number];

export interface PartInfo {
  id: PartId;
  // Module names from docs/architecture/module-map.json; empty when the part has no own module.
  modules: string[];
}

export const PARTS: readonly PartInfo[] = [
  { id: 'contracts', modules: ['contracts'] },
  { id: 'db', modules: ['db'] },
  { id: 'studio', modules: ['studio'] },
  { id: 'queue', modules: ['execution'] },
  { id: 'roles', modules: [] },
  { id: 'review', modules: [] },
  { id: 'design', modules: ['contracts'] },
  { id: 'style', modules: ['contracts'] },
  { id: 'evals', modules: ['insights'] },
];

export function isPartId(value: unknown): value is PartId {
  return typeof value === 'string' && (PART_IDS as readonly string[]).includes(value);
}

// A missing parts setting means every part is on.
export function enabledParts(parts: readonly string[] | undefined): PartId[] {
  if (parts === undefined) return [...PART_IDS];
  return PART_IDS.filter((id) => parts.includes(id));
}

export function isPartEnabled(parts: readonly string[] | undefined, id: PartId): boolean {
  return enabledParts(parts).includes(id);
}

export function partOffMessage(id: PartId): string {
  return `The ${id} part is off for this project. Turn it on: nativ parts on ${id}`;
}

// MCP tools that belong to an optional part; other tools are core.
export const TOOL_PARTS: Readonly<Record<string, PartId>> = {
  db_status: 'db',
  db_inspect: 'db',
  db_diff: 'db',
  queue_stop: 'queue',
  queue_status: 'queue',
  review: 'review',
  digest: 'review',
  triage: 'contracts',
  test_gen: 'contracts',
  contract_diff: 'contracts',
};

// CLI commands (record ids) that belong to an optional part; other commands are core.
// roles and evals have no commands. digest.undo and style.decide stay core: approvals and undo.
export const COMMAND_PARTS: Readonly<Record<string, PartId>> = {
  'db.status': 'db',
  'db.inspect': 'db',
  'db.diff': 'db',
  'db.sync': 'db',
  'db.ui': 'db',
  studio: 'studio',
  'queue.start': 'queue',
  'queue.stop': 'queue',
  'queue.pause': 'queue',
  'queue.status': 'queue',
  'runs.list': 'queue',
  'runs.show': 'queue',
  stop: 'queue',
  triage: 'contracts',
  'test.gen': 'contracts',
  'contract.diff': 'contracts',
  review: 'review',
  'digest.list': 'review',
  'digest.seen': 'review',
  'design.check': 'design',
  'style.scan': 'style',
  'style.show': 'style',
};

// Returns the "part is off" text for a tool, or null when it may run.
export function toolPartError(parts: readonly string[] | undefined, toolName: string): string | null {
  const id = TOOL_PARTS[toolName];
  if (!id) return null;
  if (isPartEnabled(parts, id)) return null;
  return partOffMessage(id);
}

// Command gate: prints the message and exits 1 when the part is off.
export function requirePart(parts: readonly string[] | undefined, id: PartId): void {
  if (isPartEnabled(parts, id)) return;
  console.error(partOffMessage(id));
  process.exit(1);
}

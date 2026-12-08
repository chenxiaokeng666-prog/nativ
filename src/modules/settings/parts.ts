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

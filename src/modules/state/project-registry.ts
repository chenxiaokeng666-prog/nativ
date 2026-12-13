import fs from 'node:fs';
import path from 'node:path';
import { mutateJsonFileSync } from '../../core/lock-manager.js';
import { readProjectId, readRootCommit } from './project-id.js';
import { sameCanonicalPath } from './canonical-path.js';

export interface RegistryEntry {
  root: string;
  rootCommit: string | null;
  lastSeen: string;
}

export type RegistryCheck =
  | { status: 'new' | 'same' }
  | { status: 'moved'; oldRoot: string }
  | { status: 'copy'; oldRoot: string };

export function registryPath(home: string): string {
  return path.join(home, 'registry.json');
}

export function readRegistry(home: string): Record<string, RegistryEntry> {
  const file = registryPath(home);
  if (!fs.existsSync(file)) return {};
  const text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  if (!text.trim()) return {};
  try {
    return JSON.parse(text) as Record<string, RegistryEntry>;
  } catch (err) {
    throw new Error(`${file} is not valid JSON (${(err as Error).message}); fix or delete it.`);
  }
}

function sameFolder(a: string, b: string): boolean {
  return sameCanonicalPath(a, b);
}

/** True when the old root still exists and carries the same id and first commit. */
function oldRootIsLive(id: string, entry: RegistryEntry): boolean {
  if (!fs.existsSync(entry.root)) return false;
  if (readProjectId(entry.root) !== id) return false;
  return readRootCommit(entry.root) === entry.rootCommit;
}

/** Compares a folder's id with the registry: new, same, moved (old root gone) or copy. */
export function checkProject(home: string, id: string, root: string): RegistryCheck {
  const entry = readRegistry(home)[id];
  if (!entry) return { status: 'new' };
  if (sameFolder(entry.root, root)) return { status: 'same' };
  if (oldRootIsLive(id, entry)) return { status: 'copy', oldRoot: entry.root };
  return { status: 'moved', oldRoot: entry.root };
}

export function copyRefusal(oldRoot: string): string {
  return `This folder is a copy of ${oldRoot}. Run \`nativ init --new-id\` to give it its own state, `
    + 'or `nativ init --adopt` if the old folder is gone.';
}

/** Records the folder under its id (updates the root after a move). Refuses for a copy. */
export function registerProject(home: string, id: string, root: string): RegistryCheck {
  const check = checkProject(home, id, root);
  if (check.status === 'copy') throw new Error(copyRefusal(check.oldRoot));
  const entry: RegistryEntry = {
    root: path.resolve(root),
    rootCommit: readRootCommit(root),
    lastSeen: new Date().toISOString(),
  };
  mutateJsonFileSync<Record<string, RegistryEntry>>(registryPath(home), (reg) => {
    reg[id] = entry;
  });
  return check;
}

export function unregisterProject(home: string, id: string): void {
  mutateJsonFileSync<Record<string, RegistryEntry>>(registryPath(home), (reg) => {
    delete reg[id];
  });
}

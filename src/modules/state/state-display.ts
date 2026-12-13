// Path of a state file for messages: the real file in either layout.
import { statePath, type StateLocation } from './state-paths.js';
import type { StateName } from './state-names.js';

export function describeStatePath(loc: StateLocation, name: StateName): string {
  return statePath(loc, name);
}

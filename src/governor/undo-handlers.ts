import { registerUndoer } from '../modules/governance/index.js';
import { undoStyle } from '../core/style/style-store.js';
import { restorePatchedValue } from './patch-applier.js';

/** Lets review undo restore style decisions and patched contract values. Safe to call twice. */
export function registerContractUndo(): void {
  registerUndoer('style', undoStyle);
  registerUndoer('contract', restorePatchedValue);
}

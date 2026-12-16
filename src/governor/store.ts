// Moved to the governance module; this path keeps old imports working.
export * from '../modules/governance/escalation-store.js';
export type { LedgerEntry, TaskFailureLedger } from '../core/task-ledger.js';
export { ledgerPath, loadLedger, mutateLedger, recordGateLeftovers } from '../core/task-ledger.js';

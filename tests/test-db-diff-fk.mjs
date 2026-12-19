import assert from 'node:assert/strict';
import { diffTable, normalizeContractForeignKey } from '../src/db/diff.ts';

const table = (foreignKeys) => ({ name: 'orders', columns: [], indexes: [], foreignKeys });
const live = (name, column, referencedColumn, referencedTable = 'quests') =>
  ({ name, column, referencedTable, referencedColumn, onDelete: 'NO ACTION' });
const composite = { columns: ['quest_id', 'mode'], references: 'quests(id, mode)' };
const norm = (raw) => normalizeContractForeignKey(raw, 'orders', 0);

// Single-column key unchanged.
const single = norm({ name: 'fk_a', column: 'user_id', referencedTable: 'users', referencedColumn: 'id' });
assert.equal(single.column, 'user_id');
assert.equal(single.unsupported, undefined);
let d = diffTable(table([single]), table([live('x', 'user_id', 'id', 'users')]));
assert.equal(d.addedForeignKeys.length + d.droppedForeignKeys.length, 0);

// Composite key matches live rows grouped by constraint name.
const comp = norm(composite);
assert.deepEqual(comp.columns, ['quest_id', 'mode']);
assert.deepEqual(comp.referencedColumns, ['id', 'mode']);
assert.equal(comp.referencedTable, 'quests');
const rows = [live('fk_q', 'quest_id', 'id'), live('fk_q', 'mode', 'mode')];
d = diffTable(table([comp]), table(rows));
assert.equal(d.addedForeignKeys.length + d.droppedForeignKeys.length, 0);

// Missing and extra composite key.
d = diffTable(table([comp]), table([]));
assert.equal(d.addedForeignKeys.length, 1);
d = diffTable(table([]), table(rows));
assert.equal(d.droppedForeignKeys.length, 1);

// Column order matters.
const swapped = norm({ columns: ['mode', 'quest_id'], references: 'quests(mode, id)' });
d = diffTable(table([swapped]), table(rows));
assert.equal(d.addedForeignKeys.length + d.droppedForeignKeys.length, 2);

// Malformed entries are reported, not thrown.
const malformed = [{}, { columns: ['a'], references: 'nope' }, { columns: ['a', 'b'], references: 't(x)' }, null];
for (const bad of malformed) {
  const fk = norm(bad);
  assert.equal(fk.unsupported, true);
  d = diffTable(table([fk]), table([]));
  assert.equal(d.name, 'orders');
  assert.equal(d.addedForeignKeys.length, 1);
}
console.log('db diff fk: ok');

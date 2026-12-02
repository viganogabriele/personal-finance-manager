import assert from 'node:assert/strict';
import test from 'node:test';

import { csvHeader, importFile, openLedger } from './audit-ledger-helpers.mjs';

const expense = '31.01.2024,Spesa,Conto dinari,Incontro,12.345,KWD,12.345,KWD,prova,Cena';
const commaExpense = '01.02.2024,Spesa,Conto dinari,Incontro,"1,250",KWD,1.250,KWD,prova,Importo con virgola';
const income = '01.02.2024,Entrata,Conto riali,Incontro,3.456,OMR,3.456,OMR,prova,Entrata';
const yen = '01.02.2024,Spesa,Conto yen,Viaggio,250.00,JPY,250,JPY,prova,Importo intero';
function csvWith(commaRow) {
  return '\uFEFF' + [csvHeader, expense, '', expense, commaRow, income, yen, ''].join('\r\n');
}

test('previews 1Money rows, reviews overlapping files and undoes only unchanged entries', async t => {
  const { db, archive } = await openLedger(t);
  const file = importFile(csvWith(''));
  const { preview, candidates, recorded } = await archive.prepareImport(file);
  assert.equal(preview.status, 'preview');
  assert.deepEqual(preview.period, { from: '2024-01-31', to: '2024-02-01' });
  assert.deepEqual(preview.rows.map(row => [row.source.line, row.status]), [
    [2, 'ready'], [4, 'ready'], [6, 'ready'], [7, 'ready'],
  ]);
  assert.deepEqual(preview.rows.filter(row => row.status === 'ready').map(row => row.movement.amount), [
    { currency: 'KWD', minorUnits: 12345 }, { currency: 'KWD', minorUnits: 12345 },
    { currency: 'OMR', minorUnits: 3456 }, { currency: 'JPY', minorUnits: 250 },
  ]);
  assert.deepEqual(preview.categories.filter(row => row.name === 'Incontro').map(row => row.type).sort(), ['expense', 'income']);
  assert.deepEqual(candidates, []);
  assert.equal(recorded, 0);
  assert.equal((await archive.snapshot()).entries.length, 0);

  assert.deepEqual(await archive.confirmImport(file), { written: 4, skipped: 0, invalid: 0, review: 0 });
  assert.deepEqual(await archive.confirmImport(file), { written: 0, skipped: 4, invalid: 0, review: 0 });
  const first = await archive.snapshot();
  assert.deepEqual(Object.fromEntries([...first.balances.values()].map(amount => [amount.currency, amount.minorUnits])),
    { KWD: -24690, OMR: 3456, JPY: -250 });
  const categories = first.categories.filter(row => row.name === 'Incontro');
  assert.deepEqual(categories.map(row => row.type).sort(), ['expense', 'income']);
  assert.equal(new Set(categories.map(row => row.id)).size, 2);

  const overlap = importFile([csvHeader, expense, ''].join('\n'), 'sovrapposto.csv');
  const prepared = await archive.prepareImport(overlap);
  assert.deepEqual(prepared.candidates.map(item => [item.line, item.matches.map(match => match.line).sort()]), [[2, [2, 4]]]);
  assert.deepEqual(await archive.confirmImport(overlap), { written: 0, skipped: 0, invalid: 0, review: 1 });
  assert.deepEqual(await archive.confirmImport(overlap, [2]), { written: 1, skipped: 0, invalid: 0, review: 0 });

  const protectedEntry = first.entries.find(row => row.movement.amount.currency === 'OMR');
  await archive.updateMovementMetadata([{ id: protectedEntry.movement.id, revision: protectedEntry.revision }],
    { tag: 'modificato' }, first.generation);
  const undo = await archive.prepareUndo(file.id);
  assert.equal(undo.removable, 3);
  assert.deepEqual(undo.protectedRows, [{ line: 6, edited: true, linked: false }]);
  assert.deepEqual(Object.fromEntries(undo.changes.map(({ amount }) => [amount.currency, amount.minorUnits])),
    { KWD: 24690, JPY: 250 });
  assert.equal(await archive.undo(undo), 3);
  const after = await archive.snapshot();
  assert.equal(after.entries.length, 2);
  assert.equal(after.entries.find(row => row.movement.id === protectedEntry.movement.id).tag, 'modificato');
  assert.deepEqual(Object.fromEntries([...after.balances.values()].map(amount => [amount.currency, amount.minorUnits])),
    { KWD: -12345, OMR: 3456, JPY: 0 });
  const states = db.prepare('SELECT line, state FROM import_rows WHERE batch_id = ? ORDER BY line').all(file.id);
  assert.deepEqual(states.map(({ line, state }) => [line, state]), [
    [2, 'undone'], [4, 'undone'], [6, 'recorded'], [7, 'undone'],
  ]);
  assert.deepEqual(await archive.confirmImport(file), { written: 3, skipped: 1, invalid: 0, review: 0 });
});

test('accepts a quoted comma decimal alongside point decimals in a 1Money CSV', async t => {
  const { archive } = await openLedger(t);
  const mixed = importFile(csvWith(commaExpense));
  const { preview } = await archive.prepareImport(mixed);
  assert.equal(preview.status, 'preview');
  assert.deepEqual(preview.rows.filter(row => row.source.line !== 5).map(row => row.status), Array(4).fill('ready'));
  const row = preview.rows.find(item => item.source.line === 5);
  const { written, invalid } = await archive.confirmImport(mixed);
  assert.deepEqual({ status: row.status, amount: row.movement?.amount, written, invalid }, {
    status: 'ready', amount: { currency: 'KWD', minorUnits: 1250 }, written: 5, invalid: 0,
  }, JSON.stringify(row.issue));
});

import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import test from 'node:test';

import { cashFlow } from '../src/domain/ledger/planning.ts';
import { incomeWithoutRefunds, ownShareMovements, refundHistory, refundTotals, refundTotalsByCategory } from '../src/domain/ledger/reimbursements.ts';
import { flowTotals, inPeriod, monthPeriod } from '../src/features/insights/summary.ts';
import { csvHeader, importFile, openLedger } from './audit-ledger-helpers.mjs';

const currencies = ['EUR', 'KWD', 'JPY'];
const decimals = { EUR: 2, KWD: 3, JPY: 0 };
const blocks = 2000;
const month = '2025-06';
const range = { from: '2020-01-01', to: '2025-06-30' };

function dateAt(day) {
  return new Date(Date.UTC(2020, 0, 1 + day)).toISOString().slice(0, 10);
}

function syntheticCsv() {
  const rows = [csvHeader];
  for (let block = 0; block < blocks; block++) {
    const currency = currencies[block % currencies.length];
    const account = `Conto prova ${block % 6}`;
    for (let slot = 0; slot < 10; slot++) {
      const refund = slot === 1;
      const income = refund || slot === 2;
      const date = dateAt(block + Number(refund)).split('-').reverse().join('.');
      const minorUnits = refund ? 300 : income ? 500 : 1000;
      const value = (minorUnits / 10 ** decimals[currency]).toFixed(decimals[currency]);
      rows.push([date, income ? 'Entrata' : 'Spesa', account, income ? 'Entrate prova' : 'Spese prova',
        value, currency, value, currency, 'sintetico', `Prova ${block}-${slot}`].join(','));
    }
  }
  return importFile(rows.join('\n'), '20000-sintetici.csv');
}

function seedRefunds(db) {
  const movements = db.prepare('SELECT id, payload FROM movements').all();
  const byNote = new Map(movements.map(({ id, payload }) => [JSON.parse(payload).note, id]));
  const addShare = db.prepare('INSERT INTO reimbursement_shares (id, expense_id, person_id, minor_units) VALUES (?, ?, ?, ?)');
  const addReceipt = db.prepare('INSERT INTO reimbursement_receipts (payment_id, share_id, minor_units) VALUES (?, ?, ?)');
  db.exec("BEGIN; INSERT INTO people (id, name) VALUES ('synthetic', 'Persona prova')");
  // The import format has no reimbursement links. Seed only those links, outside the measurements.
  for (let block = 0; block < blocks; block++) {
    const expense = byNote.get(`Prova ${block}-0`);
    const payment = byNote.get(`Prova ${block}-1`);
    const share = JSON.stringify([expense, 'synthetic']);
    addShare.run(share, expense, 'synthetic', 400);
    addReceipt.run(payment, share, 300);
  }
  db.exec('COMMIT');
}

function analysisCalculations(snapshot) {
  const movements = snapshot.entries.map(entry => entry.movement);
  const data = snapshot.reimbursements;
  const period = monthPeriod(month);
  const personal = ownShareMovements(movements, data);
  return {
    refunds: refundTotals(movements, data, period, 'EUR'),
    income: flowTotals(incomeWithoutRefunds(movements, data), period, 'EUR').income,
    categories: refundTotalsByCategory(movements, data, period, 'EUR'),
    history: refundHistory(movements, data, month, 6, 'EUR'),
    flow: cashFlow(personal, month),
  };
}

function movementCalculations(snapshot) {
  // Movimenti keeps these steps inside useMemo. Measure a history-wide search,
  // sorting, personal reporting and daily and currency totals without rendering.
  const sorted = snapshot.entries.filter(({ movement, tag }) => inPeriod(movement.date, range)
    && [movement.note, tag].some(value => value?.toLocaleLowerCase('it-IT').includes('prova')))
    .sort((a, b) => b.movement.date.localeCompare(a.movement.date));
  const movements = ownShareMovements(sorted.map(row => row.movement), snapshot.reimbursements);
  const days = new Map();
  for (const movement of movements) {
    const { currency, minorUnits } = movement.amount;
    const totals = days.get(movement.date) ?? new Map();
    totals.set(currency, (totals.get(currency) ?? 0n) + BigInt(minorUnits) * (movement.type === 'expense' ? -1n : 1n));
    days.set(movement.date, totals);
  }
  return { count: movements.length, days, latest: sorted[0].movement.date,
    totals: currencies.map(currency => flowTotals(movements, null, currency)) };
}

async function timed(t, label, work) {
  const start = performance.now();
  const value = await work();
  const ms = performance.now() - start;
  t.diagnostic(`${label}: ${ms.toFixed(1)} ms${ms > 1000 ? ' (> 1 s)' : ''}`);
  return value;
}

test('measures import, backup restore, Analisi and Movimenti with 20,000 synthetic movements', async t => {
  const { db, archive } = await openLedger(t);
  const restored = await openLedger(t);
  const file = syntheticCsv();
  const preview = await timed(t, 'Anteprima import', () => archive.prepareImport(file));
  assert.equal(preview.preview.rows.length, 20000);
  assert.deepEqual(await timed(t, 'Conferma import', () => archive.confirmImport(file)),
    { written: 20000, skipped: 0, invalid: 0, review: 0 });

  seedRefunds(db);
  const backup = await timed(t, 'Export JSON', () => archive.exportBackup());
  await timed(t, 'Ripristino JSON', () => restored.archive.restoreBackup(backup));
  const snapshot = await timed(t, 'Snapshot SQLite', () => restored.archive.snapshot());
  assert.equal(await restored.archive.exportBackup(), backup);
  assert.equal(snapshot.accounts.length, 6);
  assert.equal(snapshot.entries.length, 20000);
  assert.equal(snapshot.reimbursements.shares.length, blocks);
  assert.equal(snapshot.reimbursements.receipts.length, blocks);
  assert.deepEqual([...snapshot.balances.values()].map(amount => amount.currency).sort(), ['EUR', 'EUR', 'JPY', 'JPY', 'KWD', 'KWD']);

  const analysis = await timed(t, 'Calcoli Analisi', () => analysisCalculations(snapshot));
  assert.equal(analysis.refunds.count, 56);
  assert.equal(analysis.refunds.paid, 56000n);
  assert.equal(analysis.refunds.returned, 2100n);
  assert.equal(analysis.refunds.pending, 700n);
  assert.equal(analysis.refunds.own, 53200n);
  assert.equal(analysis.categories[0].own, 53200n);
  assert.equal(analysis.income.minorUnits, 3500n);
  assert.equal(analysis.history.at(-1).own, analysis.refunds.own);
  const monthlyExpense = analysis.flow.find(row => row.kind === 'expense' && row.currency === 'EUR' && row.categoryId === null);
  assert.equal(monthlyExpense.amount.minorUnits, analysis.refunds.own);

  const movements = await timed(t, 'Calcoli Movimenti', () => movementCalculations(snapshot));
  assert.equal(movements.count, 18000);
  assert.equal(movements.days.size, blocks);
  assert.equal(movements.latest, dateAt(blocks));
  assert.deepEqual(movements.totals.map(total => total.expense.minorUnits), [667n, 667n, 666n].map(count => count * 7600n));
  assert.deepEqual(movements.totals.map(total => total.income.minorUnits), [667n, 667n, 666n].map(count => count * 500n));
});

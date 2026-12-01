import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { parseAccountingDate } from '../src/domain/ledger/accounting-date.ts';
import { parseMoney } from '../src/domain/ledger/money.ts';
import { LedgerArchive } from '../src/features/local-ledger/archive.ts';
import { categoryAppearance } from '../src/features/categories/appearance.ts';
import { dailyFlow, flowTotals, monthPeriod, totalsByCategory } from '../src/features/insights/summary.ts';

function open() {
  const db = new DatabaseSync(':memory:');
  const archive = new LedgerArchive({
    async execAsync(sql) { db.exec(sql); },
    async getAllAsync(sql, ...params) { return db.prepare(sql).all(...params); },
    async runAsync(sql, ...params) { return db.prepare(sql).run(...params); },
  }, randomUUID);
  return archive;
}

const expense = (id, day, amount) => ({
  id, type: 'expense', accountId: 'card', date: parseAccountingDate(`2026-11-${day}`), amount: parseMoney(amount, 'EUR'), note: '',
});

test('creates, renames and deletes only unused categories', async () => {
  const archive = open();
  await archive.initialize();
  await archive.saveAccount({ id: 'card', name: 'Carta', currency: 'EUR', type: 'asset' });
  await archive.saveMovement(expense('a', '03', '25.00'), '', 'Spesa');
  const spare = await archive.createCategory('Regali', 'expense');
  let { categories, entries } = await archive.snapshot();
  const food = categories.find(item => item.name === 'Spesa');

  await archive.renameCategory(food.id, 'Supermercato');
  ({ categories, entries } = await archive.snapshot());
  assert.equal(categories.find(item => item.id === food.id).name, 'Supermercato');
  assert.equal(entries[0].movement.categoryId, food.id);

  await assert.rejects(archive.renameCategory(food.id, 'Regali'));
  await assert.rejects(archive.deleteCategory(food.id));
  await archive.deleteCategory(spare);
  ({ categories } = await archive.snapshot());
  assert.deepEqual(categories.map(item => item.name), ['Supermercato']);
});

test('summarises a month by flow, day and category without counting transfers', () => {
  const movements = [
    { ...expense('a', '03', '25.00'), categoryId: 'food' },
    { ...expense('b', '03', '15.00'), categoryId: 'food' },
    { ...expense('c', '10', '60.00'), categoryId: 'home' },
    { id: 'd', type: 'income', accountId: 'card', date: parseAccountingDate('2026-11-27'), amount: parseMoney('1000.00', 'EUR') },
    { id: 'e', type: 'transfer', fromAccountId: 'card', toAccountId: 'save', date: parseAccountingDate('2026-11-28'),
      fromAmount: parseMoney('300.00', 'EUR'), toAmount: parseMoney('300.00', 'EUR') },
    { ...expense('f', '03', '9.00'), date: parseAccountingDate('2026-12-01') },
  ];
  const period = monthPeriod('2026-11');
  assert.deepEqual(period, { from: '2026-11-01', to: '2026-11-30' });
  const totals = flowTotals(movements, period, 'EUR');
  assert.equal(totals.expense.minorUnits, 10000n);
  assert.equal(totals.income.minorUnits, 100000n);
  const days = dailyFlow(movements, period, 'EUR');
  assert.equal(days.length, 30);
  assert.equal(days[2].expense, 4000n);
  const byCategory = totalsByCategory(movements, period, 'EUR', 'expense');
  assert.deepEqual(byCategory.map(row => [row.categoryId, row.amount.minorUnits, row.share]), [['home', 6000n, 0.6], ['food', 4000n, 0.4]]);
});

test('derives a stable icon and colour from category names', () => {
  assert.equal(categoryAppearance('Spesa alimentare').icon, 'cart');
  assert.equal(categoryAppearance('Ristoranti').icon, 'food');
  assert.equal(categoryAppearance('Stipendio', 'income').icon, 'salary');
  assert.equal(categoryAppearance('Qualcosa di nuovo').icon, 'other');
  assert.equal(categoryAppearance('Bollette').color, categoryAppearance('bollette').color);
});

test('archives and restores an account while keeping its history', async () => {
  const archive = open();
  await archive.initialize();
  await archive.saveAccount({ id: 'card', name: 'Carta', currency: 'EUR', type: 'asset' });
  await archive.saveMovement(expense('a', '03', '25.00'), '', 'Spesa');
  await archive.setAccountArchived('card', true);
  let snapshot = await archive.snapshot();
  assert.equal(snapshot.accounts[0].archived, true);
  assert.equal(snapshot.entries.length, 1);
  assert.equal(snapshot.balances.get('card').minorUnits, -2500);
  await archive.setAccountArchived('card', false);
  snapshot = await archive.snapshot();
  assert.equal(snapshot.accounts[0].archived, false);
  await assert.rejects(archive.setAccountArchived('missing', true));
});

test('keeps a chosen category icon and colour through backup and restore, and reads older backups', async () => {
  const archive = open();
  await archive.initialize();
  const id = await archive.createCategory('Palestra', 'expense');
  await archive.setCategoryStyle(id, 'sport', '#3DD68C');
  await assert.rejects(archive.setCategoryStyle(id, 'not an icon!', null));
  await assert.rejects(archive.setCategoryStyle(id, null, 'red'));
  const backup = await archive.exportBackup();
  assert.equal(JSON.parse(backup).version, 11);

  const copy = open();
  await copy.initialize();
  await copy.restoreBackup(backup);
  let [restored] = (await copy.snapshot()).categories;
  assert.deepEqual([restored.icon, restored.color], ['sport', '#3DD68C']);
  assert.equal(categoryAppearance(restored.name, restored.type, restored).icon, 'sport');

  const legacy = JSON.parse(backup);
  legacy.version = 9;
  for (const row of legacy.tables.categories) { delete row.icon; delete row.color; }
  const older = open();
  await older.initialize();
  await older.restoreBackup(JSON.stringify(legacy));
  [restored] = (await older.snapshot()).categories;
  assert.deepEqual([restored.icon, restored.color], [null, null]);
});

test('keeps the exact net when gross amounts exceed safe integer precision', () => {
  const available = parseMoney('90071992547409.91', 'EUR');
  const first = expense('largest', '03', '90071992547409.91');
  const movements = [
    first,
    { ...first, id: 'income', type: 'income', amount: available },
    expense('cents', '03', '0.02'),
  ];
  const period = monthPeriod('2026-11');
  assert.equal(flowTotals(movements, period, 'EUR').net.minorUnits, -2n);
  assert.equal(flowTotals(movements, period, 'EUR').expense.minorUnits, 9007199254740993n);
  assert.equal(totalsByCategory(movements, period, 'EUR', 'expense')[0].amount.minorUnits, 9007199254740993n);
});

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { parseAccountingDate } from '../src/domain/ledger/accounting-date.ts';
import { parseMoney } from '../src/domain/ledger/money.ts';
import { LedgerArchive } from '../src/features/local-ledger/archive.ts';
import { categoryAppearance } from '../src/features/categories/appearance.ts';
import { canonicalCategoryColor, categoryColors, nextCategoryColor } from '../src/features/categories/palette.ts';
import { fillCategoryColors } from '../src/features/local-ledger/schema.ts';
import { categoryPalettes, legacyCategoryPalette } from '../src/ui/theme.ts';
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

test('merges movement and budget references, including existing limits of the same currency and month', async () => {
  const archive = open();
  await archive.initialize();
  await archive.saveAccount({ id: 'card', name: 'Carta', currency: 'EUR', type: 'asset' });
  await archive.saveMovement(expense('a', '03', '25.00'), 'tag', 'Spesa');
  const source = (await archive.snapshot()).entries[0].movement.categoryId;
  const target = await archive.createCategory('Alimentari', 'expense');
  const income = await archive.createCategory('Stipendio', 'income');
  await archive.saveBudget('2026-11', parseMoney('40.00', 'EUR'), source);
  await archive.saveBudget('2026-11', parseMoney('60.00', 'EUR'), target);
  await archive.saveBudget('2026-12', parseMoney('50.00', 'EUR'), source);
  await archive.saveMerchantRule('Bottega', source);
  await archive.captureDraft({ externalId: 'draft', source: 'manual', details: {
    date: null, amount: null, accountId: null, merchant: '', category: 'Spesa', note: '',
  } });
  await assert.rejects(archive.mergeCategories(source, income));
  assert.equal((await archive.snapshot()).entries[0].movement.categoryId, source);
  await archive.mergeCategories(source, target);
  const snapshot = await archive.snapshot();
  assert.equal(snapshot.categories.some(category => category.id === source), false);
  assert.equal(snapshot.entries[0].movement.categoryId, target);
  assert.equal(snapshot.entries[0].tag, 'tag');
  assert.equal(snapshot.entries[0].revision, 1);
  assert.equal((await archive.listMerchantRules())[0].category_id, target);
  assert.equal((await archive.listDrafts())[0].details.category, 'Alimentari');
  const backup = JSON.parse(await archive.exportBackup());
  assert.deepEqual(backup.tables.budgets.map(budget => [budget.month, budget.category_id, budget.limit_minor]).sort(),
    [['2026-11', target, 10000], ['2026-12', target, 11000]]);
  const copy = open();
  await copy.initialize();
  await copy.restoreBackup(JSON.stringify(backup));
  assert.equal((await copy.snapshot()).entries[0].movement.categoryId, target);
});

test('keeps an archived category in history and restores version 11 categories as active', async () => {
  const archive = open();
  await archive.initialize();
  await archive.saveAccount({ id: 'card', name: 'Carta', currency: 'EUR', type: 'asset' });
  await archive.saveMovement(expense('a', '03', '25.00'), '', 'Spesa');
  const id = (await archive.snapshot()).entries[0].movement.categoryId;
  const active = JSON.parse((await archive.syncSnapshot()).backup);
  assert.equal(active.version, 11);
  assert.equal(Object.hasOwn(active.tables.categories[0], 'archived'), false);
  await archive.setCategoryArchived(id, true);
  assert.equal(JSON.parse((await archive.syncSnapshot()).backup).version, 12);
  await assert.rejects(archive.saveMovement(expense('b', '04', '15.00'), '', 'Spesa'));
  await archive.saveMovement({ ...expense('a', '03', '25.00'), note: 'Modificata' }, '', 'Spesa', 0);
  const backup = await archive.exportBackup();
  const copy = open();
  await copy.initialize();
  await copy.restoreBackup(backup);
  assert.equal((await copy.snapshot()).categories[0].archived, true);
  assert.equal((await copy.snapshot()).entries[0].movement.categoryId, id);
  await copy.setCategoryArchived(id, false);
  assert.equal((await copy.snapshot()).categories[0].archived, false);
  assert.equal(JSON.parse(await copy.exportBackup()).version, 11);
  const legacy = JSON.parse(backup);
  legacy.version = 11;
  delete legacy.tables.categories[0].archived;
  await copy.restoreBackup(JSON.stringify(legacy));
  assert.equal((await copy.snapshot()).categories[0].archived, false);
  assert.equal((await copy.snapshot()).entries[0].movement.categoryId, id);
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

test('new categories take a different palette tint each, stored once and shown in the current theme (D7)', async () => {
  const archive = open();
  await archive.initialize();
  const names = ['Abbonamenti', 'Salute', 'Svago', 'Trasporti', 'Casa'];
  for (const name of names) await archive.createCategory(name, 'expense');
  await archive.createCategory('Stipendio', 'income');
  let { categories } = await archive.snapshot();
  const expenses = names.map(name => categories.find(item => item.name === name));
  assert.deepEqual(expenses.map(item => item.color), categoryColors.slice(0, 5), 'no repeated tint among the first ten');
  assert.equal(categories.find(item => item.name === 'Stipendio').color, categoryColors[0], 'income cycles on its own');
  assert.equal(categoryAppearance(expenses[1].name, 'expense', expenses[1]).color, categoryColors[1]);

  // A tint picked in the light theme is stored as its dark twin; "automatic" gets a free tint back.
  await archive.setCategoryStyle(expenses[0].id, null, categoryPalettes.light[7]);
  ({ categories } = await archive.snapshot());
  assert.equal(categories.find(item => item.id === expenses[0].id).color, categoryColors[7]);
  await archive.setCategoryStyle(expenses[0].id, null, null);
  ({ categories } = await archive.snapshot());
  assert.equal(categories.find(item => item.id === expenses[0].id).color, categoryColors[0], 'its own old tint is free again');
  assert.equal(nextCategoryColor([...categoryColors, categoryColors[0]]), categoryColors[1]);
});

test('the v2 migration colours older categories in their order, per kind', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE categories (id TEXT, name TEXT, type TEXT, color TEXT, archived INTEGER DEFAULT 0, sort_order INTEGER DEFAULT 0);
    INSERT INTO categories (id, name, type, color) VALUES ('a', 'Bollette', 'expense', NULL), ('b', 'Affitto', 'expense', NULL),
      ('c', 'Casa', 'expense', '#E46BB0'), ('d', 'Stipendio', 'income', NULL);`);
  db.exec(fillCategoryColors);
  const colors = Object.fromEntries(db.prepare('SELECT id, color FROM categories').all().map(row => [row.id, row.color]));
  // The migration writes the tints of that time; they are still recognised and shown with today's palette.
  assert.deepEqual(colors, { a: legacyCategoryPalette[1], b: legacyCategoryPalette[0], c: '#E46BB0', d: legacyCategoryPalette[0] });
  assert.equal(canonicalCategoryColor('#E46BB0'), categoryColors[2]);
});

test('the order dragged on Categorie is saved per kind and survives new categories', async () => {
  const archive = open();
  await archive.initialize();
  const a = await archive.createCategory('Alfa ordine', 'expense');
  const b = await archive.createCategory('Beta ordine', 'expense');
  const c = await archive.createCategory('Gamma ordine', 'expense');
  const income = await archive.createCategory('Entrata ordine', 'income');
  await archive.saveCategoryOrder([c, a]);
  const expenses = (await archive.snapshot()).categories.filter(item => item.type === 'expense').map(item => item.id);
  assert.deepEqual(expenses.slice(0, 2), [c, a], 'the dragged ones come first, in the dragged order');
  assert.ok(expenses.indexOf(b) > expenses.indexOf(a), 'the ones not listed keep their place after');
  assert.ok((await archive.snapshot()).categories.some(item => item.id === income), 'the other kind is untouched');
});

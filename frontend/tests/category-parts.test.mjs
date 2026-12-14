import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { parseAccountingDate } from '../src/domain/ledger/accounting-date.ts';
import {
  allocate, assertCategoryParts, categorySlices, narrowToCategory, replaceCategory, scaleMovement, withCategoryParts,
} from '../src/domain/ledger/category-parts.ts';
import { interestReceived } from '../src/domain/ledger/investments.ts';
import { parseMoney } from '../src/domain/ledger/money.ts';
import { budgetsForMonth, budgetStatus, cashFlow } from '../src/domain/ledger/planning.ts';
import { ownShareMovements, refundTotalsByCategory } from '../src/domain/ledger/reimbursements.ts';
import { validateState } from '../src/domain/ledger/sync-contract.ts';
import { analysisModel, monthBudgets } from '../src/features/insights/analysis-model.ts';
import { totalsByCategory } from '../src/features/insights/summary.ts';
import { LedgerArchive } from '../src/features/local-ledger/archive.ts';
import { exportLedgerCsv } from '../src/features/local-ledger/export-csv.ts';
import { mergeArchives } from '../src/features/sync/merge.ts';

function open() {
  const db = new DatabaseSync(':memory:');
  const archive = new LedgerArchive({
    async execAsync(sql) { db.exec(sql); },
    async getAllAsync(sql, ...params) { return db.prepare(sql).all(...params); },
    async runAsync(sql, ...params) { return db.prepare(sql).run(...params); },
  }, randomUUID);
  return { db, archive };
}

const date = parseAccountingDate('2026-11-14');
const receipt = (parts = [{ categoryId: 'food', minorUnits: 6000 }, { categoryId: 'home', minorUnits: 2000 }]) =>
  withCategoryParts({ id: 'receipt', type: 'expense', accountId: 'card', date, amount: parseMoney('80', 'EUR'), note: 'Supermercato' }, parts);

test('a split keeps the largest part as the category and refuses parts that do not add up', () => {
  const movement = receipt();
  assert.equal(movement.categoryId, 'food');
  assert.deepEqual(categorySlices(movement), [{ categoryId: 'food', minorUnits: 6000 }, { categoryId: 'home', minorUnits: 2000 }]);
  assert.doesNotThrow(() => assertCategoryParts(movement));
  assert.throws(() => assertCategoryParts({ ...movement, categoryParts: [{ categoryId: 'food', minorUnits: 6000 }, { categoryId: 'home', minorUnits: 1999 }] }));
  assert.throws(() => assertCategoryParts({ ...movement, categoryParts: [{ categoryId: 'food', minorUnits: 8000 }] }));
  assert.throws(() => assertCategoryParts({ ...movement, categoryId: 'home' }));
  assert.throws(() => assertCategoryParts({ ...movement, categoryParts: [{ categoryId: 'food', minorUnits: 4000 }, { categoryId: 'food', minorUnits: 4000 }] }));
  // The same category twice adds up; one category left is no longer a split.
  const merged = withCategoryParts(movement, [{ categoryId: 'food', minorUnits: 4000 }, { categoryId: 'food', minorUnits: 4000 }]);
  assert.equal(merged.categoryParts, undefined);
  assert.equal(merged.categoryId, 'food');
  // On a tie the first part wins, whatever the ids.
  assert.equal(receipt([{ categoryId: 'zeta', minorUnits: 4000 }, { categoryId: 'alfa', minorUnits: 4000 }]).categoryId, 'zeta');
});

test('80 € = 60 Spesa + 20 Casa: Analisi, budget and "di tasca tua" count the parts', () => {
  const movement = receipt();
  const totals = totalsByCategory([movement], { from: '2026-11-01', to: '2026-11-30' }, 'EUR', 'expense');
  assert.deepEqual(totals.map(row => [row.categoryId, row.amount.minorUnits, row.count]), [['food', 6000n, 1], ['home', 2000n, 1]]);
  assert.equal(totals[0].share, 0.75);

  const budget = { id: 'b', month: '2026-11', currency: 'EUR', category_id: 'home', limit_minor: 10000, ends_month: null };
  const flows = cashFlow([movement], '2026-11');
  assert.equal(budgetStatus(budget, flows).spent.minorUnits, 2000n);
  assert.equal(budgetStatus(budget, flows).remaining.minorUnits, 8000n);
  assert.equal(budgetStatus({ ...budget, category_id: null }, flows).spent.minorUnits, 8000n);
  assert.equal(budgetsForMonth([budget], '2026-11').length, 1);

  // Half of the receipt is owed back: 40 € di tasca tua, 30 + 10.
  const reimbursements = {
    people: [{ id: 'p', name: 'Persona prova', preferred_treatment: 'shared' }],
    shares: [{ id: 's', expense_id: 'receipt', person_id: 'p', minor_units: 4000, treatment: 'shared' }],
    receipts: [],
  };
  const [personal] = ownShareMovements([movement], reimbursements);
  assert.equal(personal.amount.minorUnits, 4000);
  assert.deepEqual(categorySlices(personal), [{ categoryId: 'food', minorUnits: 3000 }, { categoryId: 'home', minorUnits: 1000 }]);
  const byCategory = refundTotalsByCategory([movement], reimbursements, null, 'EUR');
  assert.deepEqual(byCategory.map(row => [row.categoryId, row.paid, row.own, row.pending]), [['food', 6000n, 3000n, 3000n], ['home', 2000n, 1000n, 1000n]]);
  const analysis = analysisModel({ movements: [movement], reimbursements, currency: 'EUR', selection: { mode: 'month', anchor: '2026-11-14', range: { from: '2026-11-01', to: '2026-11-30' } }, today: '2026-11-30' });
  assert.deepEqual(analysis.categories.expense.map(row => [row.categoryId, row.amount]), [['food', 3000n], ['home', 1000n]]);
  assert.equal(analysis.spent, 4000n);
  const budgets = monthBudgets({ budgets: [budget], personal: analysis.personal, month: '2026-11', currency: 'EUR', name: id => id });
  assert.equal(budgets.spent, 1000n);
});

test('allocation is exact: shares always add up to the total', () => {
  assert.deepEqual(allocate(100n, [1n, 1n, 1n]), [34n, 33n, 33n]);
  assert.deepEqual(allocate(1n, [6000n, 2000n]), [1n, 0n]);
  assert.deepEqual(allocate(0n, [5n, 5n]), [0n, 0n]);
  const scaled = scaleMovement(receipt([{ categoryId: 'a', minorUnits: 3333 }, { categoryId: 'b', minorUnits: 3333 }, { categoryId: 'c', minorUnits: 1334 }]), 101);
  assert.equal(scaled.categoryParts.reduce((sum, part) => sum + part.minorUnits, 0), 101);
  // A part scaled to nothing disappears instead of breaking the split.
  const tiny = scaleMovement(receipt(), 1);
  assert.equal(tiny.categoryParts, undefined);
  assert.equal(tiny.categoryId, 'food');
});

test('a category filter sees only its part, and merging two categories adds their parts', () => {
  const movement = receipt();
  assert.equal(narrowToCategory(movement, 'home').amount.minorUnits, 2000);
  assert.equal(narrowToCategory(movement, 'home').categoryParts, undefined);
  assert.equal(narrowToCategory(movement, 'other'), null);
  const merged = replaceCategory(movement, 'home', 'food');
  assert.equal(merged.categoryParts, undefined);
  assert.equal(merged.categoryId, 'food');
  const renamed = replaceCategory(movement, 'home', 'house');
  assert.deepEqual(renamed.categoryParts.map(part => part.categoryId), ['food', 'house']);
});

test('split income counts only its interest part', () => {
  const income = withCategoryParts({ id: 'i', type: 'income', accountId: 'card', date, amount: parseMoney('100', 'EUR') },
    [{ categoryId: 'salary', minorUnits: 9000 }, { categoryId: 'interest', minorUnits: 1000 }]);
  assert.equal(interestReceived([income], new Set(['interest']), '2026-12-31').get('EUR'), 1000n);
});

test('the archive saves a split once on the account, refuses wrong parts and keeps them through backup and sync', async () => {
  const { db, archive } = open();
  const copy = open();
  try {
    await archive.initialize();
    await copy.archive.initialize();
    await archive.saveAccount({ id: 'card', name: 'Carta', currency: 'EUR', type: 'asset' });
    const food = await archive.createCategory('Spesa', 'expense');
    const home = await archive.createCategory('Casa', 'expense');
    const salary = await archive.createCategory('Stipendio', 'income');
    const base = { id: 'receipt', type: 'expense', accountId: 'card', date, amount: parseMoney('80', 'EUR'), note: 'Supermercato' };
    const parts = [{ categoryId: food, minorUnits: 6000 }, { categoryId: home, minorUnits: 2000 }];

    await assert.rejects(archive.saveMovement({ ...base, categoryParts: [{ categoryId: food, minorUnits: 6000 }, { categoryId: home, minorUnits: 1000 }] }, '', ''));
    await assert.rejects(archive.saveMovement({ ...base, categoryParts: [{ categoryId: food, minorUnits: 6000 }, { categoryId: salary, minorUnits: 2000 }] }, '', ''));
    await archive.saveMovement({ ...base, categoryParts: parts }, 'casa', '');
    let snapshot = await archive.snapshot();
    assert.equal(snapshot.balances.get('card').minorUnits, -8000);
    assert.equal(snapshot.entries.length, 1);
    const stored = snapshot.entries[0].movement;
    assert.equal(stored.categoryId, food);
    assert.deepEqual(stored.categoryParts, parts);
    assert.equal(db.prepare('SELECT category_id FROM movements').get().category_id, food);

    // A category used only inside parts cannot be deleted.
    await assert.rejects(archive.deleteCategory(home), /in use/);

    // CSV: one row per part, same note, shared reference.
    const csv = exportLedgerCsv(snapshot.accounts, snapshot.categories, snapshot.entries).trimEnd().split('\r\n');
    assert.equal(csv.length, 3);
    assert.match(csv[1], /"Spesa","Carta","","Spesa","60\.00","EUR".*"Supermercato","receipt"$/);
    assert.match(csv[2], /"Spesa","Carta","","Casa","20\.00","EUR".*"Supermercato","receipt"$/);

    // Backup: version 21 with the parts; an older version that claims them is refused.
    const backup = await archive.exportBackup();
    assert.equal(JSON.parse(backup).version, 21);
    await copy.archive.restoreBackup(backup);
    assert.deepEqual((await copy.archive.snapshot()).entries[0].movement.categoryParts, parts);
    const older = JSON.parse(backup);
    older.version = 20;
    await assert.rejects(copy.archive.restoreBackup(JSON.stringify(older)), /invalid data/);
    const broken = JSON.parse(backup);
    const payload = JSON.parse(broken.tables.movements[0].payload);
    payload.categoryParts[1].minorUnits = 1;
    broken.tables.movements[0].payload = JSON.stringify(payload);
    await assert.rejects(copy.archive.restoreBackup(JSON.stringify(broken)), /invalid data/);

    // The sync server contract checks the parts too.
    const state = { accounts: snapshot.accounts, categories: snapshot.categories, movements: [{ id: 'receipt', revision: 1, movement: stored }], drafts: [] };
    assert.doesNotThrow(() => validateState(state));
    assert.throws(() => validateState({ ...state, movements: [{ id: 'receipt', revision: 1, movement: { ...stored, categoryParts: [{ categoryId: food, minorUnits: 8000 }, { categoryId: 'unknown', minorUnits: 0 }] } }] }));

    // Editing the amount with the parts, then with one category only.
    const revision = snapshot.entries[0].revision;
    await archive.saveMovement({ ...stored, amount: parseMoney('90', 'EUR'), categoryParts: [{ categoryId: food, minorUnits: 3000 }, { categoryId: home, minorUnits: 6000 }] }, 'casa', '', revision);
    snapshot = await archive.snapshot();
    assert.equal(snapshot.entries[0].movement.categoryId, home);
    assert.equal(snapshot.balances.get('card').minorUnits, -9000);

    // Merging Casa into Spesa adds the parts: the movement goes back to a single category.
    await archive.mergeCategories(home, food);
    snapshot = await archive.snapshot();
    assert.equal(snapshot.entries[0].movement.categoryParts, undefined);
    assert.equal(snapshot.entries[0].movement.categoryId, food);
  } finally {
    db.close();
    copy.db.close();
  }
});

test('an archive without parts keeps the older backup version and restores it', async () => {
  const { db, archive } = open();
  try {
    await archive.initialize();
    await archive.saveAccount({ id: 'card', name: 'Carta', currency: 'EUR', type: 'asset' });
    await archive.saveMovement({ id: 'plain', type: 'expense', accountId: 'card', date, amount: parseMoney('5', 'EUR') }, '', 'Spesa');
    const backup = await archive.exportBackup();
    assert.ok(JSON.parse(backup).version < 21);
    await archive.restoreBackup(backup);
    const snapshot = await archive.snapshot();
    assert.equal(snapshot.entries[0].movement.categoryParts, undefined);
    assert.equal(snapshot.entries[0].movement.amount.minorUnits, 500);
  } finally {
    db.close();
  }
});

test('sync merge moves the parts onto the twin category created on the other device', async () => {
  const local = open();
  const remote = open();
  try {
    for (const { archive } of [local, remote]) {
      await archive.initialize();
    }
    await local.archive.saveAccount({ id: 'card', name: 'Carta', currency: 'EUR', type: 'asset' });
    const baseline = await local.archive.exportBackup();
    await remote.archive.restoreBackup(baseline);
    const remoteHome = await remote.archive.createCategory('Casa', 'expense');
    const food = await local.archive.createCategory('Spesa', 'expense');
    const localHome = await local.archive.createCategory('Casa', 'expense');
    await local.archive.saveMovement({ id: 'receipt', type: 'expense', accountId: 'card', date, amount: parseMoney('80', 'EUR'),
      categoryParts: [{ categoryId: food, minorUnits: 6000 }, { categoryId: localHome, minorUnits: 2000 }] }, '', '');
    const merged = mergeArchives(baseline, await local.archive.exportBackup(), await remote.archive.exportBackup());
    await local.archive.restoreBackup(merged);
    const movement = (await local.archive.snapshot()).entries[0].movement;
    assert.deepEqual(movement.categoryParts.map(part => part.categoryId), [food, remoteHome]);
  } finally {
    local.db.close();
    remote.db.close();
  }
});

test('the add card split: the last part takes the rest and the difference is shown when the parts exceed the total', async () => {
  const { resolveCategorySplit, partEntries } = await import('../src/features/quick-add/category-split.ts');
  const ok = resolveCategorySplit(8000, [{ categoryId: 'food', amount: '60' }, { categoryId: 'home', amount: '' }], 'it', 'EUR');
  assert.deepEqual(ok.parts, [{ categoryId: 'food', minorUnits: 6000 }, { categoryId: 'home', minorUnits: 2000 }]);
  assert.equal(ok.problem, null);
  const english = resolveCategorySplit(8000, [{ categoryId: 'food', amount: '59.50' }, { categoryId: 'home', amount: '' }], 'en', 'EUR');
  assert.deepEqual(english.amounts, [5950, 2050]);
  const over = resolveCategorySplit(8000, [{ categoryId: 'food', amount: '70' }, { categoryId: 'home', amount: '15' }, { categoryId: 'gift', amount: '' }], 'it', 'EUR');
  assert.equal(over.problem, 'over');
  assert.equal(over.over, 500);
  assert.equal(over.parts, null);
  assert.equal(resolveCategorySplit(8000, [{ categoryId: 'food', amount: '' }, { categoryId: 'home', amount: '' }], 'it', 'EUR').problem, 'amount');
  assert.equal(resolveCategorySplit(8000, [{ categoryId: 'food', amount: '10' }, { categoryId: 'food', amount: '' }], 'it', 'EUR').problem, 'category');
  assert.equal(resolveCategorySplit(8000, [{ categoryId: '', amount: '10' }, { categoryId: 'home', amount: '' }], 'it', 'EUR').problem, 'category');
  assert.deepEqual(partEntries([{ categoryId: 'food', minorUnits: 6000 }, { categoryId: 'home', minorUnits: 2000 }], units => String(units / 100)),
    [{ categoryId: 'food', amount: '60' }, { categoryId: 'home', amount: '' }]);
});

test('per category, own + returned + pending is always what was paid, never below zero', () => {
  for (const [amount, parts, owed, received] of [
    [3, [1, 1, 1], 1, 0], [100, [33, 33, 34], 50, 17], [7, [3, 4], 7, 3], [1001, [500, 1, 500], 999, 998], [10, [9, 1], 1, 1],
  ]) {
    const movement = withCategoryParts({ id: 'x', type: 'expense', accountId: 'card', date, amount: { currency: 'EUR', minorUnits: amount } },
      parts.map((minorUnits, index) => ({ categoryId: `c${index}`, minorUnits })));
    const data = {
      people: [{ id: 'p', name: 'Persona prova', preferred_treatment: 'shared' }],
      shares: [{ id: 's', expense_id: 'x', person_id: 'p', minor_units: owed, treatment: 'shared' }],
      receipts: received ? [{ payment_id: 'pay', share_id: 's', minor_units: received }] : [],
    };
    const payment = { id: 'pay', type: 'income', accountId: 'card', date, amount: { currency: 'EUR', minorUnits: received || 1 } };
    const rows = refundTotalsByCategory([movement, payment], data, null, 'EUR');
    for (const row of rows) {
      assert.equal(row.own + row.returned + row.pending, row.paid);
      assert.ok(row.own >= 0n && row.returned >= 0n && row.pending >= 0n);
    }
    assert.equal(rows.reduce((sum, row) => sum + row.own, 0n), BigInt(amount - owed));
    assert.equal(rows.reduce((sum, row) => sum + row.returned, 0n), BigInt(received));
  }
});

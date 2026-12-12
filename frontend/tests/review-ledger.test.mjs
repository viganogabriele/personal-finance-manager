import assert from 'node:assert/strict';
import test from 'node:test';
import { openLedger } from './audit-ledger-helpers.mjs';
import { budgetsForMonth } from '../src/domain/ledger/planning.ts';

test('D-01: merging overlapping limits preserves starts, gaps, currency and end months', async t => {
  const { archive } = await openLedger(t);
  const a = await archive.createCategory('Cibo', 'expense');
  const b = await archive.createCategory('Bar', 'expense');
  await archive.saveBudget('2026-01', { currency: 'EUR', minorUnits: 10000 }, a);
  await archive.endBudget('2026-03', 'EUR', a);
  await archive.saveBudget('2026-02', { currency: 'EUR', minorUnits: 5000 }, b);
  await archive.endBudget('2026-04', 'EUR', b);
  await archive.saveBudget('2026-05', { currency: 'EUR', minorUnits: 2000 }, b);
  await archive.saveBudget('2026-02', { currency: 'USD', minorUnits: 3000 }, a);
  await archive.mergeCategories(a, b);
  await archive.restoreBackup(await archive.exportBackup());
  const { budgets } = await archive.planning();
  assert.ok(budgets.every(row => row.category_id === b));
  const amount = (month, currency) => budgetsForMonth(budgets, '2026-0' + month).find(row => row.currency === currency)?.limit_minor;
  assert.deepEqual([1, 2, 3, 4, 5].map(m => amount(m, 'EUR')), [10000, 15000, 5000, undefined, 2000]);
  assert.equal(amount(2, 'USD'), 3000);
});

test('D-02: choose whether merged income counts as interest and remove stale references', async t => {
  for (const include of [true, false]) {
    const { archive } = await openLedger(t);
    const first = await archive.createCategory('Interessi', 'income');
    const second = await archive.createCategory('Cedole', 'income');
    await archive.savePreference('interest_categories', first);
    await archive.savePreference('last_category_income', first);
    await archive.mergeCategories(first, second, include);
    const { preferences } = await archive.snapshot();
    assert.equal(preferences.interest_categories, include ? second : undefined);
    assert.equal(preferences.last_category_income, second);
  }
});

test('N-05: budget revisions travel with the snapshot used for analysis', async t => {
  const { archive } = await openLedger(t);
  const old = await archive.snapshot();
  await archive.saveBudget('2026-12', { currency: 'EUR', minorUnits: 240000 }, null);
  const current = await archive.snapshot();
  assert.deepEqual(old.budgets, []);
  assert.equal(current.budgets[0].limit_minor, 240000);
  await archive.endBudget('2026-12', 'EUR', null);
  assert.deepEqual((await archive.snapshot()).budgets, []);
});

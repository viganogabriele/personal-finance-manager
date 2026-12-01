import assert from 'node:assert/strict';
import test from 'node:test';

import { parseAccountingDate as date } from '../src/domain/ledger/accounting-date.ts';
import { calendarOccurrences, dayOffset, futureLedgerChanges, projectBalance } from '../src/domain/ledger/forecast.ts';

const rule = {
  id: 'bills', account_id: 'cash', name: 'Bollette', kind: 'expense', frequency: 'monthly',
  starts_on: date('2026-12-02'), amount_minor: 42000, estimated: 0,
};

test('month-end occurrences keep stable IDs and return to the original day after February', () => {
  const monthly = { ...rule, starts_on: date('2028-01-31') };
  const overrides = [{ recurrence_id: rule.id, date: date('2028-02-29'), amount_minor: 30000, skipped: 1, movement_id: null }];
  const entries = calendarOccurrences([monthly], overrides, date('2028-01-01'), date('2028-04-30'));
  assert.deepEqual(entries.map(item => item.date), ['2028-01-31', '2028-02-29', '2028-03-31', '2028-04-30']);
  assert.deepEqual(calendarOccurrences([monthly], [], date('2028-02-01'), date('2028-02-29')).map(item => item.id), [entries[1].id]);
  assert.equal(entries[1].status, 'skipped');
  assert.equal(entries[1].amountMinor, 30000);
});

test('baseline and temporary scenarios project exact per-account end-of-day balances', () => {
  const from = date('2026-11-30');
  const through = dayOffset(from, 29);
  const salary = { ...rule, id: 'salary', name: 'Stipendio', kind: 'income', amount_minor: 220000, starts_on: date('2026-12-05') };
  const otherAccount = { ...rule, id: 'other', account_id: 'card' };
  const items = calendarOccurrences([rule, salary, otherAccount], [], from, through);
  const initial = { currency: 'EUR', minorUnits: 53000 };
  const base = projectBalance('cash', initial, items, from, through);
  assert.equal(base.min.minorUnits, 11000);
  assert.equal(base.minDate, '2026-12-02');
  assert.deepEqual(base.days.map(day => day.changes.map(change => change.label)), [['Bollette'], ['Stipendio']]);

  const added = projectBalance('cash', initial, items, from, through,
    { kind: 'add', accountId: 'cash', date: date('2026-12-04'), amountMinor: 18000 });
  assert.equal(added.min.minorUnits, -7000);
  assert.equal(added.minDate, '2026-12-04');
  const moved = projectBalance('cash', initial, items, from, through,
    { kind: 'move', id: items.find(item => item.rule.id === rule.id).id, date: date('2026-12-06') });
  assert.equal(moved.min.minorUnits, 53000);
  assert.deepEqual(projectBalance('cash', initial, items, from, through), base);
});

test('a linked future debit is counted once and each future transfer leg keeps its currency', () => {
  const from = date('2026-11-30');
  const through = dayOffset(from, 29);
  const accounts = new Map([['cash', { id: 'cash', currency: 'EUR' }], ['usd', { id: 'usd', currency: 'USD' }]]);
  const charge = { id: 'actual', date: date('2026-12-03'), type: 'expense', accountId: 'cash', amount: { minorUnits: 41500, currency: 'EUR' } };
  const transfer = { id: 'transfer', date: date('2026-12-04'), type: 'transfer',
    fromAccountId: 'cash', toAccountId: 'usd', fromAmount: { currency: 'EUR', minorUnits: 1000 }, toAmount: { currency: 'USD', minorUnits: 1150 } };
  const items = calendarOccurrences([rule], [{
    recurrence_id: rule.id, date: rule.starts_on, amount_minor: null, skipped: 0, movement_id: charge.id,
  }], from, through);
  const euro = projectBalance('cash', { currency: 'EUR', minorUnits: 53000 }, items, from, through,
    undefined, futureLedgerChanges(accounts, 'cash', [charge, transfer], from));
  assert.deepEqual(euro.days.map(day => [day.date, day.closing.minorUnits]), [['2026-12-03', 11500], ['2026-12-04', 10500]]);
  const usd = projectBalance('usd', { currency: 'USD', minorUnits: 0 }, items, from, through,
    undefined, futureLedgerChanges(accounts, 'usd', [charge, transfer], from));
  assert.deepEqual(usd.days[0].closing, { currency: 'USD', minorUnits: 1150 });
});

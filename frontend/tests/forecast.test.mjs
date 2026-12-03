import assert from 'node:assert/strict';
import test from 'node:test';

import { parseAccountingDate as date } from '../src/domain/ledger/accounting-date.ts';
import { calendarOccurrences, dayOffset, monthlyCostMinor, validateOccurrenceException, futureLedgerChanges, projectBalance } from '../src/domain/ledger/forecast.ts';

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

const dates = (cadence, startsOn, from, through, extra = {}) =>
  calendarOccurrences([{ ...rule, cadence, starts_on: date(startsOn), ...extra }], [], date(from), date(through)).map(item => item.date);

test('every frequency generates its own dates', () => {
  assert.deepEqual(dates('weekly', '2026-12-02', '2026-12-01', '2026-12-31'), ['2026-12-02', '2026-12-09', '2026-12-16', '2026-12-23', '2026-12-30']);
  assert.deepEqual(dates('weekly', '2026-12-02', '2027-01-01', '2027-01-20'), ['2027-01-06', '2027-01-13', '2027-01-20']);
  assert.deepEqual(dates('quarterly', '2026-11-30', '2026-11-01', '2027-12-31'), ['2026-11-30', '2027-02-28', '2027-05-30', '2027-08-30', '2027-11-30']);
  assert.deepEqual(dates('yearly', '2028-02-29', '2028-01-01', '2032-12-31'), ['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29']);
  assert.deepEqual(dates(null, '2026-12-02', '2026-12-01', '2027-02-28'), ['2026-12-02', '2027-01-02', '2027-02-02']);
  assert.deepEqual(dates(null, '2026-12-02', '2026-12-01', '2027-02-28', { frequency: 'once' }), ['2026-12-02']);
  assert.deepEqual(dates(null, '2026-03-14', '2026-01-01', '2028-12-31', { subscription_months: 12 }), ['2026-03-14', '2027-03-14', '2028-03-14']);
});

test('an end date stops every frequency', () => {
  assert.deepEqual(dates('weekly', '2026-12-02', '2026-12-01', '2026-12-31', { recurrence_ends_before: date('2026-12-16') }), ['2026-12-02', '2026-12-09']);
});

test('only dates of the schedule accept an exception', () => {
  const weekly = { ...rule, cadence: 'weekly', starts_on: date('2026-12-02') };
  const exception = day => ({ recurrence_id: rule.id, date: date(day), amount_minor: null, skipped: 1, movement_id: null });
  validateOccurrenceException(exception('2026-12-09'), weekly);
  assert.throws(() => validateOccurrenceException(exception('2026-12-10'), weekly));
  assert.throws(() => validateOccurrenceException(exception('2026-12-09'), { ...weekly, cadence: 'quarterly' }));
});

test('monthly cost spreads each frequency over a month', () => {
  assert.equal(monthlyCostMinor({ ...rule, amount_minor: 1200, cadence: 'weekly' }), 5200);
  assert.equal(monthlyCostMinor({ ...rule, amount_minor: 9000, cadence: 'quarterly' }), 3000);
  assert.equal(monthlyCostMinor({ ...rule, amount_minor: 12000, cadence: 'yearly' }), 1000);
  assert.equal(monthlyCostMinor({ ...rule, amount_minor: 42000, subscription_months: 12 }), 3500);
  assert.equal(monthlyCostMinor({ ...rule, amount_minor: 4000 }), 4000);
  assert.equal(monthlyCostMinor({ ...rule, frequency: 'once' }), 0);
});

test('weekly monthly cost rounds exactly in minor units for large valid amounts', () => {
  assert.equal(monthlyCostMinor({ ...rule, cadence: 'weekly', amount_minor: 1_000_000_000_000_000 }), 4_333_333_333_333_333);
});

test('weekly monthly cost stays numeric for large valid amounts', () => {
  const result = monthlyCostMinor({ ...rule, cadence: 'weekly', amount_minor: Number.MAX_SAFE_INTEGER });
  assert.equal(typeof result, 'number');
  assert.equal(result, Number(39031196770544294n));
});

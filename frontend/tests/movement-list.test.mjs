import assert from 'node:assert/strict';
import test from 'node:test';

import { moneyFromMinorUnits } from '../src/domain/ledger/money.ts';
import {
  dayBars, dayNet, expenseShares, groupByDay, movementPeople, movementTotals, refundBadges, refundDeposits,
} from '../src/features/insights/movement-list.ts';

const people = [{ id: 'a', name: 'Persona A', preferred_treatment: 'shared' }, { id: 'b', name: 'Persona B', preferred_treatment: 'shared' }];
const expense = (id, units, date) => ({ id, type: 'expense', accountId: 'card', date, amount: moneyFromMinorUnits(units, 'EUR') });
const income = (id, units, date) => ({ id, type: 'income', accountId: 'bank', date, amount: moneyFromMinorUnits(units, 'EUR') });
const share = (expenseId, personId, units) => ({ id: JSON.stringify([expenseId, personId]), expense_id: expenseId, person_id: personId, minor_units: units, treatment: 'shared' });
const receipt = (paymentId, expenseId, personId, units) => ({ payment_id: paymentId, share_id: JSON.stringify([expenseId, personId]), minor_units: units });

const movements = [
  expense('pizza', 4200, '2026-11-28'), expense('flight', 80000, '2026-11-27'), expense('fuel', 6000, '2026-11-27'),
  income('salary', 200000, '2026-11-25'), income('refund', 50000, '2026-11-27'),
];
const data = {
  people,
  shares: [share('pizza', 'a', 2100), share('flight', 'b', 40660), share('fuel', 'a', 6000)],
  receipts: [receipt('refund', 'flight', 'b', 40000), receipt('refund', 'fuel', 'a', 6000)],
};

test('refund badges say waiting, partial or returned', () => {
  const badges = refundBadges(movements, data);
  assert.equal(badges.get('pizza').state, 'waiting');
  assert.equal(badges.get('pizza').pending, 2100n);
  assert.equal(badges.get('flight').state, 'partial');
  assert.equal(badges.get('flight').pending, 660n);
  assert.equal(badges.get('fuel').state, 'returned');
  assert.equal(badges.has('salary'), false);
});

test('a deposit knows who paid and how many expenses it covers', () => {
  const deposits = refundDeposits(data);
  assert.equal(deposits.get('refund').expenses, 2);
  assert.equal(deposits.get('refund').amount, 46000n);
  assert.equal(deposits.has('salary'), false);
});

test('people filter finds expenses with their share and the deposits they sent', () => {
  const involved = movementPeople(data);
  assert.deepEqual([...involved.get('pizza')], ['a']);
  assert.deepEqual([...involved.get('flight')], ['b']);
  assert.deepEqual([...involved.get('refund')].sort(), ['a', 'b']);
});

test('expense shares report what came back per person', () => {
  assert.deepEqual(expenseShares('flight', data), [{ personId: 'b', promised: 40660n, received: 40000n, pending: 660n }]);
});

test('filtered totals equal the sum of the rows', () => {
  const totals = movementTotals(movements, data, 'EUR');
  assert.equal(totals.expense, 4200n + 80000n + 6000n);
  assert.equal(totals.refunds, 46000n);
  assert.equal(totals.income + totals.refunds, 200000n + 50000n, 'income and refunds add up to the income rows');
  assert.equal(totals.count, 5);
  const day = movementTotals(movements.filter(movement => movement.date === '2026-11-27'), data, 'EUR');
  assert.equal(day.expense, 86000n);
  assert.equal(day.refunds, 46000n);
  assert.equal(day.income, 4000n);
});

test('other currencies are left out of a currency total', () => {
  const rows = [...movements, { ...expense('usd', 1000, '2026-11-28'), amount: moneyFromMinorUnits(1000, 'USD') }];
  assert.equal(movementTotals(rows, data, 'EUR').expense, 90200n);
  assert.equal(movementTotals(rows, data, 'USD').expense, 1000n);
});

test('a short period has a bar for every calendar day', () => {
  const bars = dayBars(movements, { from: '2026-11-01', to: '2026-11-30' }, 'EUR');
  assert.equal(bars.length, 30);
  assert.equal(bars.find(bar => bar.date === '2026-11-27').expense, 86000n);
  assert.equal(bars.find(bar => bar.date === '2026-11-26').expense, 0n);
});

test('a long period only has bars for days with movements', () => {
  const bars = dayBars(movements, null, 'EUR');
  assert.deepEqual(bars.map(bar => bar.date), ['2026-11-25', '2026-11-27', '2026-11-28']);
});

test('rows are grouped by day and a day has its net', () => {
  const sorted = [...movements].sort((a, b) => b.date.localeCompare(a.date)).map(movement => ({ movement }));
  const groups = groupByDay(sorted);
  assert.deepEqual(groups.map(group => [group.date, group.entries.length]), [['2026-11-28', 1], ['2026-11-27', 3], ['2026-11-25', 1]]);
  assert.equal(dayNet(groups[1].entries.map(entry => entry.movement)).get('EUR'), 50000n - 86000n);
});

test('the summary bars are days up to two months and months beyond', async () => {
  const { flowBars } = await import('../src/features/insights/movement-list.ts');
  const month = flowBars(movements, { from: '2026-11-01', to: '2026-11-30' }, 'EUR');
  assert.equal(month.unit, 'day');
  assert.equal(month.bars.length, 30);
  assert.equal(month.bars.find(bar => bar.key === '2026-11-27').expense, 86000n);
  const year = flowBars(movements, { from: '2026-01-01', to: '2026-12-31' }, 'EUR');
  assert.equal(year.unit, 'month');
  assert.equal(year.bars.length, 12);
  assert.equal(year.bars[10].key, '2026-11');
  assert.equal(year.bars[10].expense, 90200n);
  const all = flowBars(movements, null, 'EUR');
  assert.deepEqual(all.bars.map(bar => bar.key), ['2026-11']);
  assert.equal(flowBars([], null, 'EUR').bars.length, 0);
});

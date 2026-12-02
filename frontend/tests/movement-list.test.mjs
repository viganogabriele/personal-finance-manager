import assert from 'node:assert/strict';
import test from 'node:test';

import { moneyFromMinorUnits } from '../src/domain/ledger/money.ts';
import { expenseOutcomes } from '../src/domain/ledger/reimbursements.ts';
import {
  dayNets, expenseShareRows, expensesCovered, filterEntries, listTotals, refundStatus,
} from '../src/features/insights/movement-list.ts';

const people = [{ id: 'a', name: 'Persona A', preferred_treatment: 'shared' }, { id: 'b', name: 'Persona B', preferred_treatment: 'shared' }];
const expense = (id, units, date, extra = {}) => ({ id, type: 'expense', accountId: 'card', date, amount: moneyFromMinorUnits(units, extra.currency ?? 'EUR'), ...extra });
const income = (id, units, date, extra = {}) => ({ id, type: 'income', accountId: 'bank', date, amount: moneyFromMinorUnits(units, extra.currency ?? 'EUR'), ...extra });
const share = (expenseId, personId, units) => ({ id: JSON.stringify([expenseId, personId]), expense_id: expenseId, person_id: personId, minor_units: units, treatment: 'shared' });
const receipt = (paymentId, expenseId, personId, units) => ({ payment_id: paymentId, share_id: JSON.stringify([expenseId, personId]), minor_units: units });

const movements = [
  expense('dinner', 8000, '2026-11-20'),
  expense('flight', 80000, '2026-11-21'),
  expense('coffee', 320, '2026-11-21'),
  expense('usd', 1000, '2026-11-22', { currency: 'USD' }),
  income('salary', 200000, '2026-11-25'),
  income('deposit', 50000, '2026-11-26'),
  { id: 'move', type: 'transfer', date: '2026-11-27', fromAccountId: 'bank', toAccountId: 'card',
    fromAmount: moneyFromMinorUnits(1000, 'EUR'), toAmount: moneyFromMinorUnits(1000, 'EUR') },
];
const entries = movements.map(movement => ({ movement, tag: '' }));
const reimbursements = {
  people,
  shares: [share('dinner', 'a', 4000), share('flight', 'a', 30000), share('flight', 'b', 20000)],
  receipts: [receipt('deposit', 'dinner', 'a', 4000), receipt('deposit', 'flight', 'a', 10000)],
};
const lookup = { accounts: new Map([['card', { name: 'Carta' }], ['bank', { name: 'Conto' }]]), categories: new Map() };
const none = { kind: '', period: null, day: '', accountId: '', categoryId: '', personId: '', currency: '', term: '' };
const sum = (rows, type, sign = 1n) => rows.filter(({ movement }) => movement.type === type && movement.amount.currency === 'EUR')
  .reduce((total, { movement }) => total + BigInt(movement.amount.minorUnits) * sign, 0n);

test('the totals are the sums of the rows, whatever the filters', () => {
  const filterSets = [none, { ...none, kind: 'expense' }, { ...none, personId: 'a' }, { ...none, personId: 'b' },
    { ...none, day: '2026-11-21' }, { ...none, period: { from: '2026-11-21', to: '2026-11-26' } }, { ...none, term: 'carta' }];
  for (const filters of filterSets) {
    const rows = filterEntries(entries, filters, lookup, reimbursements);
    const totals = listTotals(rows.map(row => row.movement), reimbursements, 'EUR');
    assert.equal(totals.expense, sum(rows, 'expense'));
    assert.equal(totals.income + totals.refunds, sum(rows, 'income'));
    assert.equal(totals.net, sum(rows, 'income') - sum(rows, 'expense'));
    const days = dayNets(rows.map(row => row.movement));
    const dayTotal = [...days.values()].reduce((total, byCurrency) => total + (byCurrency.get('EUR') ?? 0n), 0n);
    assert.equal(dayTotal, totals.net);
  }
});

test('refunds are separated from income and counted once', () => {
  const totals = listTotals(movements, reimbursements, 'EUR');
  assert.equal(totals.refunds, 14000n);
  assert.equal(totals.income, 200000n + 50000n - 14000n);
  assert.equal(totals.expense, 8000n + 80000n + 320n);
});

test('the person filter keeps their expenses and the deposits that repaid them', () => {
  const ids = (personId) => filterEntries(entries, { ...none, personId }, lookup, reimbursements).map(row => row.movement.id).sort();
  assert.deepEqual(ids('a'), ['deposit', 'dinner', 'flight']);
  assert.deepEqual(ids('b'), ['flight']);
});

test('rows are newest first and the day filter keeps one day', () => {
  const rows = filterEntries(entries, none, lookup, reimbursements);
  assert.deepEqual(rows.map(row => row.movement.date), [...rows.map(row => row.movement.date)].sort().reverse());
  assert.deepEqual(filterEntries(entries, { ...none, day: '2026-11-21' }, lookup, reimbursements).map(row => row.movement.id).sort(), ['coffee', 'flight']);
});

test('status pills come from the per-expense outcomes of C1', () => {
  const outcomes = expenseOutcomes(movements, reimbursements);
  assert.deepEqual(refundStatus('dinner', outcomes, reimbursements)?.state, 'returned');
  const flight = refundStatus('flight', outcomes, reimbursements);
  assert.equal(flight?.state, 'partial');
  assert.equal(flight?.amount, 40000n);
  assert.deepEqual(flight?.people.map(person => person.id), ['a', 'b']);
  assert.equal(refundStatus('coffee', outcomes, reimbursements), null);
  assert.equal(refundStatus('salary', outcomes, reimbursements), null);
});

test('a deposit says how many expenses it covers and the detail lists each person', () => {
  assert.equal(expensesCovered('deposit', reimbursements), 2);
  assert.equal(expensesCovered('salary', reimbursements), 0);
  const rows = expenseShareRows('flight', reimbursements);
  assert.deepEqual(rows.map(row => [row.person.id, row.promised, row.received, row.remaining]), [['a', 30000, 10000, 20000], ['b', 20000, 0, 20000]]);
});

import assert from 'node:assert/strict';
import test from 'node:test';

import { moneyFromMinorUnits } from '../src/domain/ledger/money.ts';
import {
  assertReimbursements, expenseOutcomes, incomeWithoutRefunds, ownShareMovements, refundHistory, refundTotals, refundTotalsByCategory,
} from '../src/domain/ledger/reimbursements.ts';

const people = [{ id: 'a', name: 'Persona A', preferred_treatment: 'shared' }, { id: 'b', name: 'Persona B', preferred_treatment: 'shared' }];
const expense = (id, units, date, extra = {}) => ({ id, type: 'expense', accountId: 'card', date, amount: moneyFromMinorUnits(units, extra.currency ?? 'EUR'), ...extra });
const income = (id, units, date, extra = {}) => ({ id, type: 'income', accountId: 'bank', date, amount: moneyFromMinorUnits(units, extra.currency ?? 'EUR'), ...extra });
const share = (expenseId, personId, units, treatment = 'shared') => ({ id: JSON.stringify([expenseId, personId]), expense_id: expenseId, person_id: personId, minor_units: units, treatment });
const receipt = (paymentId, expenseId, personId, units) => ({ payment_id: paymentId, share_id: JSON.stringify([expenseId, personId]), minor_units: units });
const data = (shares = [], receipts = []) => ({ people, shares, receipts });
const eur = 'EUR';
const november = { from: '2026-11-01', to: '2026-11-30' };
const december = { from: '2026-12-01', to: '2026-12-31' };

/** Whatever the case, paid = own + returned + pending: no money vanishes. */
function assertBalanced(movements, reimbursements) {
  for (const outcome of expenseOutcomes(movements, reimbursements).values()) {
    assert.equal(outcome.paid, outcome.own + outcome.returned + outcome.pending);
    assert.ok(outcome.own >= 0n && outcome.returned >= 0n && outcome.pending >= 0n);
  }
}

test('a fully refunded expense costs nothing out of pocket', () => {
  const movements = [expense('e', 6000, '2026-11-03'), income('p', 6000, '2026-11-10')];
  const refunds = data([share('e', 'a', 6000)], [receipt('p', 'e', 'a', 6000)]);
  assertReimbursements(movements, refunds);
  assert.deepEqual(refundTotals(movements, refunds, november, eur), { currency: eur, paid: 6000n, own: 0n, returned: 6000n, pending: 0n, count: 1 });
  assert.deepEqual(ownShareMovements(movements, refunds), [], 'neither the expense nor the deposit remains in the personal view');
  assertBalanced(movements, refunds);
});

test('a partial refund leaves the rest out of pocket and the received part visible', () => {
  const movements = [expense('e', 6000, '2026-11-03'), income('p', 2500, '2026-11-10')];
  const refunds = data([share('e', 'a', 4000)], [receipt('p', 'e', 'a', 2500)]);
  assertReimbursements(movements, refunds);
  const totals = refundTotals(movements, refunds, november, eur);
  assert.equal(totals.paid, 6000n);
  assert.equal(totals.own, 2000n);
  assert.equal(totals.returned, 2500n);
  assert.equal(totals.pending, 1500n);
  assertBalanced(movements, refunds);
});

test('several people repay one expense in parts', () => {
  const movements = [expense('e', 6000, '2026-11-03'), income('pa', 2500, '2026-11-10'), income('pb', 500, '2026-11-11')];
  const refunds = data([share('e', 'a', 4000), share('e', 'b', 1000)], [receipt('pa', 'e', 'a', 2500), receipt('pb', 'e', 'b', 500)]);
  assertReimbursements(movements, refunds);
  const totals = refundTotals(movements, refunds, november, eur);
  assert.deepEqual([totals.paid, totals.own, totals.returned, totals.pending], [6000n, 1000n, 3000n, 2000n]);
  assert.equal(ownShareMovements(movements, refunds).filter(move => move.type === 'expense')[0].amount.minorUnits, 1000);
  assertBalanced(movements, refunds);
});

test('an expense made for someone else is entirely owed back until it arrives', () => {
  const movements = [expense('flight', 80000, '2026-11-05')];
  const refunds = data([share('flight', 'a', 80000)]);
  const totals = refundTotals(movements, refunds, november, eur);
  assert.deepEqual([totals.paid, totals.own, totals.returned, totals.pending], [80000n, 0n, 0n, 80000n]);
  assert.deepEqual(ownShareMovements(movements, refunds), []);
});

test('error 2: a promised share that has not arrived is pending, never counted as returned', () => {
  const movements = [expense('e', 10000, '2026-11-03')];
  const refunds = data([share('e', 'a', 7000)]);
  const totals = refundTotals(movements, refunds, november, eur);
  assert.equal(totals.returned, 0n);
  assert.equal(totals.pending, 7000n);
  assert.equal(totals.own, 3000n, 'own = paid minus everything promised, and the pending part is shown next to it');
});

test('error 1: a "personal" share no longer makes the refund vanish', () => {
  const movements = [expense('e', 6000, '2026-11-03'), income('p', 2500, '2026-11-10')];
  for (const treatment of ['shared', 'personal']) {
    const refunds = data([share('e', 'a', 4000, treatment)], [receipt('p', 'e', 'a', 2500)]);
    const totals = refundTotals(movements, refunds, november, eur);
    assert.deepEqual([totals.paid, totals.own, totals.returned, totals.pending], [6000n, 2000n, 2500n, 1500n], treatment);
    assertBalanced(movements, refunds);
  }
});

test('a refund that arrives in another month on another account belongs to the month of the expense', () => {
  const movements = [expense('e', 30000, '2026-11-28', { accountId: 'card' }), income('p', 30000, '2026-12-04', { accountId: 'bank' })];
  const refunds = data([share('e', 'a', 30000)], [receipt('p', 'e', 'a', 30000)]);
  assertReimbursements(movements, refunds);
  assert.deepEqual(refundTotals(movements, refunds, november, eur), { currency: eur, paid: 30000n, own: 0n, returned: 30000n, pending: 0n, count: 1 });
  assert.equal(refundTotals(movements, refunds, december, eur).paid, 0n, 'December has no expense');
  assert.deepEqual(incomeWithoutRefunds(movements, refunds), [], 'the deposit is not December income');
  const history = refundHistory(movements, refunds, '2026-12', 3, eur);
  assert.deepEqual(history.map(row => [row.month, row.paid, row.returned]), [['2026-10', 0n, 0n], ['2026-11', 30000n, 30000n], ['2026-12', 0n, 0n]]);
});

test('only the allocated part of a deposit stops being income', () => {
  const movements = [expense('e', 2000, '2026-11-03'), income('p', 3200, '2026-11-10')];
  const refunds = data([share('e', 'a', 1500)], [receipt('p', 'e', 'a', 1500)]);
  const rest = incomeWithoutRefunds(movements, refunds);
  assert.equal(rest.length, 1);
  assert.equal(rest[0].amount.minorUnits, 1700);
});

test('different currencies never mix and a deposit must use the expense currency', () => {
  const movements = [
    expense('eur', 5000, '2026-11-03'), expense('usd', 10000, '2026-11-04', { currency: 'USD' }),
    income('usd-in', 4000, '2026-11-10', { currency: 'USD' }), income('eur-in', 4000, '2026-11-10'),
  ];
  const refunds = data([share('eur', 'a', 5000), share('usd', 'a', 10000)], [receipt('usd-in', 'usd', 'a', 4000)]);
  assertReimbursements(movements, refunds);
  const euros = refundTotals(movements, refunds, november, eur);
  const dollars = refundTotals(movements, refunds, november, 'USD');
  assert.deepEqual([euros.paid, euros.own, euros.returned, euros.pending], [5000n, 0n, 0n, 5000n]);
  assert.deepEqual([dollars.paid, dollars.own, dollars.returned, dollars.pending], [10000n, 0n, 4000n, 6000n]);
  assert.throws(() => assertReimbursements(movements, data([share('usd', 'a', 10000)], [receipt('eur-in', 'usd', 'a', 4000)])), /different currency/);
});

test('totals respect the period and group by category', () => {
  const movements = [
    expense('food', 10000, '2026-11-03', { categoryId: 'food' }), expense('tech', 80000, '2026-11-09', { categoryId: 'tech' }),
    expense('food2', 5000, '2026-11-20', { categoryId: 'food' }), expense('old', 99900, '2026-10-30', { categoryId: 'food' }),
    income('p', 20000, '2026-12-02'),
  ];
  const refunds = data([share('tech', 'a', 60000), share('food', 'a', 5000)], [receipt('p', 'tech', 'a', 20000)]);
  const rows = refundTotalsByCategory(movements, refunds, november, eur);
  assert.deepEqual(rows.map(row => row.categoryId), ['tech', 'food']);
  const [tech, food] = rows;
  assert.deepEqual([tech.paid, tech.own, tech.returned, tech.pending], [80000n, 20000n, 20000n, 40000n]);
  assert.deepEqual([food.paid, food.own, food.returned, food.pending, food.count], [15000n, 10000n, 0n, 5000n, 2], 'the October expense is out of the period');
  const sum = rows.reduce((total, row) => total + row.own, 0n);
  assert.equal(sum, refundTotals(movements, refunds, november, eur).own);
});

test('prototype figures: 3.129,27 paid, 1.801,67 out of pocket, 500,00 returned, 827,60 pending', () => {
  const movements = [
    expense('laptop', 122900, '2026-11-02'), expense('family', 84620, '2026-11-06'), expense('rest', 3129_27 - 122900 - 84620, '2026-11-18'),
    income('deposit', 50000, '2026-11-20'), income('salary', 215000, '2026-11-27'),
  ];
  const refunds = data(
    [share('laptop', 'a', 40000), share('family', 'a', 84620), share('rest', 'b', 132760 - 40000 - 84620)],
    [receipt('deposit', 'laptop', 'a', 40000), receipt('deposit', 'family', 'a', 10000)],
  );
  assertReimbursements(movements, refunds);
  const totals = refundTotals(movements, refunds, november, eur);
  assert.deepEqual([totals.paid, totals.own, totals.returned, totals.pending], [312927n, 180167n, 50000n, 82760n]);
  assert.equal(incomeWithoutRefunds(movements, refunds).reduce((sum, move) => sum + move.amount.minorUnits, 0), 215000);
  assertBalanced(movements, refunds);
});

test('an expense with no shares is entirely out of pocket and amounts stay integer minor units', () => {
  const movements = [expense('e', 1999, '2026-11-03'), expense('yen', 5000, '2026-11-03', { currency: 'JPY' })];
  const outcomes = expenseOutcomes(movements, data());
  assert.deepEqual(outcomes.get('e'), { expenseId: 'e', paid: 1999n, own: 1999n, returned: 0n, pending: 0n });
  assert.equal(refundTotals(movements, data(), null, 'JPY').own, 5000n);
});

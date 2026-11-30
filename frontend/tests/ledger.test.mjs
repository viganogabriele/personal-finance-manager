import assert from 'node:assert/strict';
import test from 'node:test';

import { parseAccountingDate } from '../src/domain/ledger/accounting-date.ts';
import {
  calculateBalances,
  calculateExpenseTotals,
  getMovementPostings,
} from '../src/domain/ledger/ledger.ts';
import { moneyFromMinorUnits, parseMoney } from '../src/domain/ledger/money.ts';

const date = parseAccountingDate('2026-07-01');
const current = { id: 'current', currency: 'EUR', type: 'asset', name: 'Current', archived: false };
const savings = { id: 'savings', currency: 'EUR', type: 'asset', name: 'Savings', archived: false };
const dollars = { id: 'dollars', currency: 'USD', type: 'asset', name: 'Dollars', archived: false };
const card = { id: 'card', currency: 'EUR', type: 'liability', name: 'Card', archived: false };
const accounts = [current, savings, dollars, card];
const accountsById = new Map(accounts.map((account) => [account.id, account]));

const expense = {
  id: 'expense',
  date,
  type: 'expense',
  accountId: current.id,
  amount: parseMoney('46.72', 'EUR'),
};

const income = {
  id: 'income',
  date,
  type: 'income',
  accountId: current.id,
  amount: parseMoney('1000', 'EUR'),
};

const transfer = {
  id: 'transfer',
  date,
  type: 'transfer',
  fromAccountId: current.id,
  toAccountId: savings.id,
  fromAmount: parseMoney('300', 'EUR'),
  toAmount: parseMoney('300', 'EUR'),
};

const exchange = {
  id: 'exchange',
  date,
  type: 'transfer',
  fromAccountId: current.id,
  toAccountId: dollars.id,
  fromAmount: parseMoney('100', 'EUR'),
  toAmount: parseMoney('108.50', 'USD'),
};

test('parses decimal strings into exact minor units', () => {
  assert.deepEqual(parseMoney('0.1', 'EUR'), { currency: 'EUR', minorUnits: 10 });
  assert.deepEqual(parseMoney('-0.01', 'USD'), { currency: 'USD', minorUnits: -1 });
  assert.deepEqual(parseMoney('-0.00', 'USD'), { currency: 'USD', minorUnits: 0 });
  assert.equal(parseMoney('90071992547409.91', 'EUR').minorUnits, Number.MAX_SAFE_INTEGER);

  for (const amount of ['1.001', '0.1e2', '1,20', 'NaN', '', '90071992547409.92']) {
    assert.throws(() => parseMoney(amount, 'EUR'));
  }
  assert.throws(() => parseMoney('12', 'ZZZ'), /unsupported currency/i);
  assert.throws(() => moneyFromMinorUnits(0.5, 'EUR'), /safe integer/i);
});

test('accepts real calendar dates without timezone conversion', () => {
  assert.equal(parseAccountingDate('2024-02-29'), '2024-02-29');
  assert.equal(parseAccountingDate('2000-02-29'), '2000-02-29');

  const invalidDates = ['1900-02-29', '2026-02-29', '2026-04-31', '2026-7-1', '2026-00-10', '0000-01-01'];
  for (const invalidDate of invalidDates) {
    assert.throws(() => parseAccountingDate(invalidDate), /accounting date/i);
  }
});

test('posts expenses, income, transfers and both original currency amounts', () => {
  assert.deepEqual(getMovementPostings(expense, accountsById), [
    { accountId: current.id, amount: { currency: 'EUR', minorUnits: -4672 } },
  ]);
  assert.deepEqual(getMovementPostings(income, accountsById), [
    { accountId: current.id, amount: { currency: 'EUR', minorUnits: 100000 } },
  ]);
  assert.deepEqual(getMovementPostings(transfer, accountsById), [
    { accountId: current.id, amount: { currency: 'EUR', minorUnits: -30000 } },
    { accountId: savings.id, amount: { currency: 'EUR', minorUnits: 30000 } },
  ]);
  assert.deepEqual(getMovementPostings(exchange, accountsById), [
    { accountId: current.id, amount: { currency: 'EUR', minorUnits: -10000 } },
    { accountId: dollars.id, amount: { currency: 'USD', minorUnits: 10850 } },
  ]);

  assert.deepEqual(calculateBalances(accounts, [expense, income, transfer, exchange]), new Map([
    [current.id, { currency: 'EUR', minorUnits: 55328 }],
    [savings.id, { currency: 'EUR', minorUnits: 30000 }],
    [dollars.id, { currency: 'USD', minorUnits: 10850 }],
    [card.id, { currency: 'EUR', minorUnits: 0 }],
  ]));
});

test('rejects invalid movement signs, amounts, dates and accounts', () => {
  const invalidMovements = [
    [{ ...expense, amount: parseMoney('-1', 'EUR') }, /positive/i],
    [{ ...income, amount: parseMoney('0', 'EUR') }, /positive/i],
    [{ ...expense, amount: { currency: 'EUR', minorUnits: '1' } }, /integer/i],
    [{ ...expense, amount: parseMoney('1', 'USD') }, /currency/i],
    [{ ...income, accountId: 'unknown' }, /unknown account/i],
    [{ ...expense, date: '2026-04-31' }, /calendar date/i],
    [{ ...transfer, toAccountId: current.id }, /different/i],
    [{ ...transfer, toAmount: parseMoney('299', 'EUR') }, /equal amounts/i],
    [{ ...exchange, toAmount: parseMoney('0', 'USD') }, /positive/i],
    [{ ...exchange, toAccountId: savings.id }, /currency/i],
  ];

  for (const [movement, expectedError] of invalidMovements) {
    assert.throws(() => getMovementPostings(movement, accountsById), expectedError);
  }
});

test('derives balances again when a movement is changed or deleted', () => {
  const editedExpense = { ...expense, amount: parseMoney('20.01', 'EUR') };
  const before = calculateBalances(accounts, [income, expense, exchange]);

  const updated = calculateBalances(accounts, [income, editedExpense, exchange]);
  assert.equal(updated.get(current.id).minorUnits, 87999);
  const withoutExchange = calculateBalances(accounts, [income, editedExpense]);
  assert.equal(withoutExchange.get(current.id).minorUnits, 97999);
  assert.equal(withoutExchange.get(dollars.id).minorUnits, 0);
  assert.equal(before.get(current.id).minorUnits, 85328);
  assert.equal(before.get(dollars.id).minorUnits, 10850);
});

test('keeps opening balances, adjustments and card payments out of period expenses', () => {
  const opening = { ...income, id: 'opening', type: 'opening' };
  const cardExpense = { ...expense, id: 'card-expense', accountId: card.id };
  const payment = {
    ...transfer,
    id: 'card-payment',
    toAccountId: card.id,
    fromAmount: cardExpense.amount,
    toAmount: cardExpense.amount,
  };
  const adjustment = {
    ...income,
    id: 'adjustment',
    type: 'adjustment',
    amount: parseMoney('-0.01', 'EUR'),
  };
  const oldExpense = { ...expense, id: 'old-expense', date: parseAccountingDate('2026-06-30') };
  const dollarExpense = {
    ...expense,
    id: 'dollar-expense',
    accountId: dollars.id,
    amount: parseMoney('0.10', 'USD'),
  };
  const movements = [opening, cardExpense, payment, adjustment, transfer, oldExpense, dollarExpense];

  assert.equal(calculateBalances(accounts, [cardExpense]).get(card.id).minorUnits, -4672);
  const balances = calculateBalances(accounts, movements);
  assert.equal(balances.get(card.id).minorUnits, 0);
  assert.equal(balances.get(current.id).minorUnits, 60655);
  assert.deepEqual(calculateExpenseTotals(movements, { from: date, through: date }), new Map([
    ['EUR', { currency: 'EUR', minorUnits: 4672 }],
    ['USD', { currency: 'USD', minorUnits: 10 }],
  ]));
});

test('guards repeated IDs and sums exactly regardless of intermediate totals', () => {
  assert.throws(() => calculateBalances(accounts, [income, income]), /duplicate movement id/i);
  assert.throws(
    () => calculateExpenseTotals([expense, expense], { from: date, through: date }),
    /duplicate movement id/i,
  );
  assert.throws(() => calculateBalances([current, current], []), /duplicate account id/i);
  const distinctPurchases = calculateBalances(accounts, [
    expense,
    { ...expense, id: 'another-purchase' },
  ]);
  assert.equal(distinctPurchases.get(current.id).minorUnits, -9344);

  const large = { ...income, amount: moneyFromMinorUnits(Number.MAX_SAFE_INTEGER, 'EUR') };
  const plus = { ...income, id: 'one-unit', amount: parseMoney('0.01', 'EUR') };
  const minus = { ...expense, amount: plus.amount };
  assert.throws(() => calculateBalances(accounts, [large, plus]), RangeError);
  for (const movements of [[large, plus, minus], [minus, large, plus]]) {
    assert.equal(calculateBalances(accounts, movements).get(current.id).minorUnits, Number.MAX_SAFE_INTEGER);
  }
});

test('accepts a negative opening balance and rejects a second opening for that account', () => {
  const opening = {
    ...expense,
    id: 'opening',
    type: 'opening',
    accountId: card.id,
    amount: parseMoney('-50.00', 'EUR'),
  };
  assert.equal(calculateBalances(accounts, [opening]).get(card.id).minorUnits, -5000);
  assert.throws(
    () => calculateBalances(accounts, [opening, { ...opening, id: 'other-opening' }]),
    /only one opening balance/i,
  );
});

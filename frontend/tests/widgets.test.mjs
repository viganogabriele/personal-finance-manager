import assert from 'node:assert/strict';
import test from 'node:test';

import { parseAccountingDate } from '../src/domain/ledger/accounting-date.ts';
import { parseMoney } from '../src/domain/ledger/money.ts';
import { widgetData } from '../src/features/widgets/data.ts';

const today = parseAccountingDate('2026-11-18');
const accounts = [
  { id: 'cc', name: 'Conto Corrente', currency: 'EUR', type: 'asset', archived: false, favorite: 1 },
  { id: 'card', name: 'Carta', currency: 'EUR', type: 'asset', archived: false, favorite: 0 },
  { id: 'etf', name: 'ETF', currency: 'EUR', type: 'asset', archived: false, kind: 'investment', favorite: 1 },
];
const input = hidden => ({
  accounts, balances: new Map([['cc', parseMoney('2140', 'EUR')], ['card', parseMoney('310.5', 'EUR')], ['etf', parseMoney('9000', 'EUR')]]),
  movements: [
    { id: 'a', type: 'expense', accountId: 'card', date: today, amount: parseMoney('12.4', 'EUR') },
    { id: 'b', type: 'expense', accountId: 'cc', date: parseAccountingDate('2026-11-02'), amount: parseMoney('100', 'EUR') },
    { id: 'c', type: 'expense', accountId: 'cc', date: parseAccountingDate('2026-10-31'), amount: parseMoney('999', 'EUR') },
  ],
  reimbursements: { people: [{ id: 'p', name: 'Persona prova', preferred_treatment: 'shared' }],
    shares: [{ id: 's', expense_id: 'b', person_id: 'p', minor_units: 5000, treatment: 'shared' }], receipts: [] },
  recurrences: [{ id: 'rent', account_id: 'cc', name: 'Affitto', kind: 'expense', frequency: 'monthly', starts_on: '2026-01-01', amount_minor: 82500,
    estimated: 0, subscription_months: null, ends_before: null, recurrence_ends_before: null, cadence: null }],
  occurrenceExceptions: [], today, language: 'it', hidden, t: text => text,
});

test('the widget shows spent today and this month (your share), favourite cash accounts and the next payment', () => {
  const data = widgetData(input(false));
  assert.equal(data.spentToday, '12,40 €');
  assert.equal(data.spentMonth, '62,40 €');
  assert.equal(data.monthName, 'Novembre');
  // Investments are not cash: the favourite ETF is left out.
  assert.deepEqual(data.accounts, [{ name: 'Conto Corrente', balance: '2.140,00 €' }]);
  assert.equal(data.next.name, 'Affitto');
  assert.equal(data.next.amount, '−825,00 €');
  assert.equal(data.hidden, false);
  assert.deepEqual([data.day, data.month, data.zero, data.next.day], ['2026-11-18', '2026-11', '0,00 €', '2026-12-01']);
});

test('with the amounts hidden only names and dates leave the app', () => {
  const data = widgetData(input(true));
  assert.equal(data.hidden, true);
  assert.equal(JSON.stringify(data).includes('€'), false);
  assert.deepEqual(data.accounts, [{ name: 'Conto Corrente' }]);
  assert.equal(data.next.amount, undefined);
  assert.equal(data.zero, undefined);
});

test('the choice about amounts follows the lock until the person decides', async () => {
  const { widgetAmountsHidden } = await import('../src/features/widgets/data.ts');
  assert.equal(widgetAmountsHidden(true, null), true);
  assert.equal(widgetAmountsHidden(false, null), false);
  assert.equal(widgetAmountsHidden(true, false), false);
  assert.equal(widgetAmountsHidden(false, true), true);
});

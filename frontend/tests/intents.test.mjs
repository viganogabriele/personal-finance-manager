import assert from 'node:assert/strict';
import test from 'node:test';

import { parseMoney } from '../src/domain/ledger/money.ts';
import { addExpenseParams, intentCatalogs } from '../src/features/intents/catalog.ts';

const accounts = [
  { id: 'cc', name: 'Conto Corrente', currency: 'EUR', type: 'asset', archived: false },
  { id: 'old', name: 'Vecchio', currency: 'EUR', type: 'asset', archived: true },
];
const input = locked => ({
  accounts, balances: new Map([['cc', parseMoney('1234.5', 'EUR')], ['old', parseMoney('0', 'EUR')]]),
  categories: [{ id: 'food', name: 'Spesa', type: 'expense' }, { id: 'pay', name: 'Stipendio', type: 'income' },
    { id: 'gone', name: 'Vecchia', type: 'expense', archived: 1 }],
  movements: [
    { id: 'a', type: 'expense', accountId: 'cc', date: '2026-11-03', amount: parseMoney('40', 'EUR'), categoryId: 'food' },
    { id: 'b', type: 'expense', accountId: 'cc', date: '2026-10-30', amount: parseMoney('99', 'EUR'), categoryId: 'food' },
  ],
  reimbursements: { people: [{ id: 'p', name: 'Persona prova', preferred_treatment: 'shared' }],
    shares: [{ id: 's', expense_id: 'a', person_id: 'p', minor_units: 1000, treatment: 'shared' }], receipts: [] },
  today: '2026-11-18', language: 'it', locked,
});

test('Siri reads open accounts with their balance, expense categories and the month spent (your share)', () => {
  const catalogs = intentCatalogs(input(false));
  assert.deepEqual(catalogs.account, [{ id: 'cc', title: 'Conto Corrente', subtitle: 'EUR', metadata: { balance: '1.234,50 €' } }]);
  assert.deepEqual(catalogs.category, [{ id: 'food', title: 'Spesa' }]);
  assert.equal(catalogs.summary[0].id, 'month');
  assert.deepEqual(catalogs.summary[0].metadata, { spent: '30,00 €', month: '2026-11' });
});

test('with the app lock on no amount leaves the app', () => {
  const catalogs = intentCatalogs(input(true));
  assert.equal(catalogs.account[0].metadata, undefined);
  assert.equal(catalogs.summary[0].metadata, undefined);
  assert.equal(JSON.stringify(catalogs).includes('€'), false);
});

test('the add-expense parameters as the intent sends them', () => {
  assert.deepEqual(addExpenseParams({ amount: '18.4', categoryId: 'food', accountId: 'cc', note: ' bar ' }),
    { amount: 18.4, categoryId: 'food', accountId: 'cc', note: 'bar' });
  assert.deepEqual(addExpenseParams({ amount: null, categoryId: null }), { amount: undefined, categoryId: undefined, accountId: undefined, note: undefined });
  assert.equal(addExpenseParams({ amount: '-3' }).amount, undefined);
  assert.equal(addExpenseParams({ amount: 'abc' }).amount, undefined);
});

test('only the bridge can ask the card to save by itself, once', async () => {
  const { issueAutosaveToken, takeAutosaveToken } = await import('../src/features/intents/autosave.ts');
  const token = issueAutosaveToken();
  assert.equal(takeAutosaveToken('1'), false);
  assert.equal(takeAutosaveToken(undefined), false);
  assert.equal(takeAutosaveToken(token), true);
  assert.equal(takeAutosaveToken(token), false);
});

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { parseMoney } from '../src/domain/ledger/money.ts';
import { addExpenseParams, intentCatalogs, resolveIntentMovement } from '../src/features/intents/catalog.ts';
import { LedgerArchive } from '../src/features/local-ledger/archive.ts';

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

test('Siri reads open accounts with their balance, separate expense/income categories and the month spent (your share)', () => {
  const catalogs = intentCatalogs(input(false));
  assert.deepEqual(catalogs.account, [{ id: 'cc', title: 'Conto Corrente', subtitle: 'EUR', metadata: { balance: '1.234,50 €' } }]);
  assert.deepEqual(catalogs.category, [{ id: 'food', title: 'Spesa' }]);
  assert.deepEqual(catalogs.incomeCategory, [{ id: 'pay', title: 'Stipendio' }]);
  assert.equal(catalogs.summary[0].id, 'month');
  assert.deepEqual(catalogs.summary[0].metadata, { spent: '30,00 €', month: '2026-11' });
});

test('resolveIntentMovement prevents category mismatch from flipping kind and verifies writable accounts', async () => {
  const categories = [
    { id: 'food', name: 'Spesa', type: 'expense' },
    { id: 'pay', name: 'Stipendio', type: 'income' },
    { id: 'old', name: 'Vecchia', type: 'income', archived: 1 },
  ];
  const allAccounts = [
    { id: 'cc', name: 'Conto Corrente', currency: 'EUR', type: 'asset', archived: false },
    { id: 'inv', name: 'ETF', currency: 'EUR', type: 'asset', kind: 'investment', archived: false },
    { id: 'ro', name: 'Casa', currency: 'EUR', type: 'asset', spaceId: 'sp1', archived: false },
    { id: 'arch', name: 'Chiuso', currency: 'EUR', type: 'asset', archived: true },
  ];
  const readOnly = new Set(['sp1']);

  // Income intent with expense category: keeps kind=income, drops wrong category, forbids autosave!
  const wrongIncome = resolveIntentMovement({ startKind: 'income', categoryId: 'food', accountId: 'cc', amount: '50', categories, accounts: allAccounts, readOnlySpaceIds: readOnly });
  assert.deepEqual([wrongIncome.kind, wrongIncome.category, wrongIncome.allowAutosave], ['income', undefined, false]);

  // Expense intent with income category: keeps kind=expense, drops wrong category, forbids autosave!
  const wrongExpense = resolveIntentMovement({ startKind: 'expense', categoryId: 'pay', accountId: 'cc', amount: '12', categories, accounts: allAccounts, readOnlySpaceIds: readOnly });
  assert.deepEqual([wrongExpense.kind, wrongExpense.category, wrongExpense.allowAutosave], ['expense', undefined, false]);

  // Archived, investment or read-only account: never autosaves.
  for (const accountId of ['inv', 'ro', 'arch']) {
    const blocked = resolveIntentMovement({ startKind: 'income', categoryId: 'pay', accountId, amount: '50', categories, accounts: allAccounts, readOnlySpaceIds: readOnly });
    assert.equal(blocked.allowAutosave, false, `should block autosave for ${accountId}`);
  }

  // Valid income intent saves as income and increases the account balance in LedgerArchive.
  const validIncome = resolveIntentMovement({ startKind: 'income', categoryId: 'pay', accountId: 'cc', amount: '100', categories, accounts: allAccounts, readOnlySpaceIds: readOnly });
  assert.deepEqual([validIncome.kind, validIncome.category?.name, validIncome.allowAutosave], ['income', 'Stipendio', true]);

  const db = new DatabaseSync(':memory:');
  const archive = new LedgerArchive({
    async execAsync(sql) { db.exec(sql); },
    async getAllAsync(sql, ...params) { return db.prepare(sql).all(...params); },
    async runAsync(sql, ...params) { return db.prepare(sql).run(...params); },
  }, randomUUID);
  try {
    await archive.initialize();
    await archive.saveAccount({ id: 'cc', name: 'Conto Corrente', currency: 'EUR', type: 'asset' });
    await archive.saveMovement({
      id: 'opening-cc',
      type: 'opening',
      accountId: 'cc',
      date: '2026-12-01',
      amount: parseMoney('500', 'EUR'),
    }, '', '');
    await archive.saveMovement({
      id: 'siri-income-1',
      type: validIncome.kind,
      accountId: 'cc',
      date: '2026-12-26',
      amount: parseMoney('100', 'EUR'),
    }, '', validIncome.category.name);
    const after = await archive.snapshot();
    assert.equal(after.balances.get('cc').minorUnits, 60000);
  } finally {
    db.close();
  }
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

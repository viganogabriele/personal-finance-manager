import assert from 'node:assert/strict';
import test from 'node:test';

import { parseAccountingDate as date } from '../src/domain/ledger/accounting-date.ts';
import { commitmentsSummary } from '../src/features/commitments/summary.ts';

const eur = minorUnits => ({ currency: 'EUR', minorUnits });
const account = (id, type = 'asset') => ({ id, name: id, currency: 'EUR', type, archived: false, openedOn: date('2026-01-01') });
const expense = (id, day, minorUnits) => ({ id, type: 'expense', date: date(day), accountId: 'bank', amount: eur(minorUnits), note: id });
const luca = { id: 'p-luca', name: 'Luca', preferred_treatment: 'shared' };
const giulia = { id: 'p-giulia', name: 'Giulia', preferred_treatment: 'shared' };

const data = {
  accounts: [account('bank'), account('loan-giulia'), account('mortgage', 'liability'), account('settled', 'liability')],
  balances: new Map([['bank', eur(100000)], ['loan-giulia', eur(15000)], ['mortgage', eur(-315000)], ['settled', eur(0)]]),
  entries: [
    { movement: expense('volo', '2026-11-27', 80000) },
    { movement: expense('pizza', '2026-12-02', 4200) },
    { movement: { id: 'loan-giulia', type: 'transfer', date: date('2026-10-10'), fromAccountId: 'bank', toAccountId: 'loan-giulia',
      fromAmount: eur(30000), toAmount: eur(30000) } },
    { movement: { id: 'mortgage', type: 'opening', date: date('2026-01-01'), accountId: 'mortgage', amount: eur(-420000) } },
  ],
  reimbursements: {
    people: [luca, giulia],
    shares: [
      { id: 's1', expense_id: 'volo', person_id: luca.id, minor_units: 40000, treatment: 'shared' },
      { id: 's2', expense_id: 'pizza', person_id: luca.id, minor_units: 2100, treatment: 'shared' },
      { id: 's3', expense_id: 'pizza', person_id: giulia.id, minor_units: 2100, treatment: 'shared' },
    ],
    receipts: [{ payment_id: 'pay', share_id: 's1', minor_units: 10000 }, { payment_id: 'pay', share_id: 's3', minor_units: 2100 }],
  },
  personalLoans: [
    { account_id: 'loan-giulia', person_id: giulia.id }, { account_id: 'mortgage', person_id: luca.id }, { account_id: 'settled', person_id: luca.id },
  ],
  recurrences: [
    { id: 'music', account_id: 'bank', name: 'Musica', kind: 'expense', frequency: 'monthly', starts_on: date('2026-11-03'), amount_minor: 1099, estimated: 0, subscription_months: 1 },
    { id: 'insurance', account_id: 'bank', name: 'Assicurazione', kind: 'expense', frequency: 'monthly', starts_on: date('2026-03-14'), amount_minor: 42000, estimated: 0, subscription_months: 12 },
    { id: 'old', account_id: 'bank', name: 'Vecchio', kind: 'expense', frequency: 'monthly', starts_on: date('2025-01-01'), amount_minor: 999, estimated: 0, subscription_months: 1, ends_before: date('2026-06-01') },
    { id: 'rent', account_id: 'bank', name: 'Affitto', kind: 'expense', frequency: 'monthly', starts_on: date('2026-01-01'), amount_minor: 50000, estimated: 0 },
  ],
  occurrenceExceptions: [],
};

test('the four totals match their lists and stay separate', () => {
  const summary = commitmentsSummary(data, date('2026-12-02'));
  assert.deepEqual(summary.receivable.map(share => [share.id, share.remaining]), [['s2', 2100], ['s1', 30000]]);
  assert.equal(summary.receivableTotals.get('EUR'), 32100);
  assert.deepEqual(summary.lent.map(loan => [loan.account.id, loan.remaining, loan.original]), [['loan-giulia', 15000, 30000]]);
  assert.equal(summary.lentTotals.get('EUR'), 15000);
  assert.deepEqual(summary.owed.map(loan => [loan.account.id, loan.remaining, loan.original]), [['mortgage', 315000, 420000]]);
  assert.equal(summary.owedTotals.get('EUR'), 315000);
});

test('recurring costs divide yearly and quarterly rules, count plain recurrences and skip ended ones', () => {
  const extra = [
    { id: 'gym', account_id: 'bank', name: 'Palestra', kind: 'expense', frequency: 'monthly', cadence: 'weekly', starts_on: date('2026-12-05'), amount_minor: 1200, estimated: 0 },
    { id: 'tax', account_id: 'bank', name: 'Tassa', kind: 'expense', frequency: 'monthly', cadence: 'quarterly', starts_on: date('2026-10-20'), amount_minor: 9000, estimated: 0 },
    { id: 'stop', account_id: 'bank', name: 'Chiusa', kind: 'expense', frequency: 'monthly', starts_on: date('2026-01-01'), amount_minor: 500, estimated: 0, recurrence_ends_before: date('2026-12-01') },
    { id: 'pay', account_id: 'bank', name: 'Stipendio', kind: 'income', frequency: 'monthly', starts_on: date('2026-01-27'), amount_minor: 200000, estimated: 0 },
  ];
  const summary = commitmentsSummary({ ...data, recurrences: [...data.recurrences, ...extra] }, date('2026-12-02'));
  assert.deepEqual(summary.recurring.map(item => [item.rule.id, item.monthly, item.next?.date]), [
    ['music', 1099, '2026-12-03'], ['gym', 5200, '2026-12-05'], ['rent', 50000, '2027-01-01'],
    ['tax', 3000, '2027-01-20'], ['insurance', 3500, '2027-03-14'],
  ]);
  assert.equal(summary.monthlyTotals.get('EUR'), 1099 + 5200 + 50000 + 3000 + 3500);
  assert.deepEqual(summary.calendar.map(item => [item.rule.id, item.date]), [
    ['music', '2026-12-03'], ['gym', '2026-12-05'], ['gym', '2026-12-12'],
  ]);
});

test('people owe the sum of open shares and loans to them; settled shares drop out', () => {
  const { peopleOwing } = commitmentsSummary(data, date('2026-12-02'));
  assert.deepEqual(peopleOwing.map(({ person, totals }) => [person.name, totals.get('EUR')]), [['Giulia', 15000], ['Luca', 32100]]);
});

test('an archive with nothing open is empty', () => {
  const summary = commitmentsSummary({ ...data, reimbursements: { people: [], shares: [], receipts: [] }, personalLoans: [], recurrences: [] }, date('2026-12-02'));
  assert.equal(summary.empty, true);
});


test('monthly recurring costs remain exact for large valid rules and their sum', () => {
  const base = { account_id: 'bank', kind: 'expense', frequency: 'monthly', starts_on: date('2026-12-02'), estimated: 0 };
  const recurrences = [
    { ...base, id: 'large', name: 'Large', cadence: 'weekly', amount_minor: Number.MAX_SAFE_INTEGER },
    { ...base, id: 'safe', name: 'Safe', amount_minor: Number.MAX_SAFE_INTEGER },
    { ...base, id: 'small', name: 'Small', amount_minor: 1 },
  ];
  const summary = commitmentsSummary({ ...data, recurrences }, date('2026-12-02'));
  assert.equal(summary.recurring.find(item => item.rule.id === 'large').monthly, 39031196770544294n);
  assert.equal(summary.monthlyTotals.get('EUR'), 48038396025285286n);
  const safeOnly = commitmentsSummary({ ...data, recurrences: recurrences.slice(1) }, date('2026-12-02'));
  assert.equal(safeOnly.monthlyTotals.get('EUR'), 9007199254740992n);
});

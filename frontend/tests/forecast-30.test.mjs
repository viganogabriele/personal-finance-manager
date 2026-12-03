import test from 'node:test';
import assert from 'node:assert/strict';
import { forecast30Days } from '../src/domain/ledger/forecast-30.ts';

const account = (id, currency) => ({ id, currency, name: id, type: 'asset', archived: false });
const rule = (id, cadence, starts_on, kind = 'expense') => ({ id, account_id: 'eur', name: id, kind, frequency: cadence === 'once' ? 'once' : 'monthly', cadence: cadence === 'once' || cadence === 'monthly' ? null : cadence, starts_on, amount_minor: 100, estimated: 0 });
const opening = (id, currency, amount) => ({ id: `open-${id}`, type: 'opening', accountId: id, date: '2028-01-01', amount: { currency, minorUnits: amount } });

test('30 giorni inclusivi, cadenze, eccezioni e movimenti collegati', () => {
  const rules = ['once', 'monthly', 'weekly', 'quarterly', 'yearly'].map(c => rule(c, c, '2028-01-31'));
  const movements = [opening('eur', 'EUR', 10000),
    { id: 'linked', type: 'expense', accountId: 'eur', date: '2028-02-01', amount: { currency: 'EUR', minorUnits: 200 } },
    { id: 'edge', type: 'income', accountId: 'eur', date: '2028-02-29', amount: { currency: 'EUR', minorUnits: 50 } },
    { id: 'outside', type: 'income', accountId: 'eur', date: '2028-03-01', amount: { currency: 'EUR', minorUnits: 999 } }];
  const exceptions = [
    { recurrence_id: 'once', date: '2028-01-31', amount_minor: null, skipped: 0, movement_id: 'linked' },
    { recurrence_id: 'weekly', date: '2028-02-07', amount_minor: null, skipped: 1, movement_id: null },
    { recurrence_id: 'weekly', date: '2028-02-14', amount_minor: 250, skipped: 0, movement_id: null },
  ];
  const result = forecast30Days({ from: '2028-01-31', accounts: [account('eur', 'EUR')], movements, recurrences: rules, exceptions });
  assert.equal(result.through, '2028-02-29');
  assert.equal(result.base.balances.get('eur').minorUnits, 8900);
});

test('totali multivaluta, precisione e scenari in entrata e uscita', () => {
  const input = { from: '2028-01-01', accounts: [account('eur', 'EUR'), account('jpy', 'JPY'), account('kwd', 'KWD')],
    movements: [opening('eur', 'EUR', 10000), opening('jpy', 'JPY', 1000), opening('kwd', 'KWD', 1234)], recurrences: [], exceptions: [] };
  assert.equal(forecast30Days(input).base.referenceTotal, null);
  const quotes = [{ date: '2028-01-01', currency: 'JPY', unitsPerEuro: '100', source: 'manual' }, { date: '2028-01-01', currency: 'KWD', unitsPerEuro: '0.5', source: 'manual' }];
  const income = forecast30Days({ ...input, quotes, scenario: { accountId: 'kwd', date: '2028-01-30', kind: 'income', amountMinor: 500 } });
  assert.equal(income.base.referenceTotal.minorUnits, 11247n);
  assert.equal(income.scenario.balances.get('kwd').minorUnits, 1734);
  assert.equal(income.scenario.referenceTotal.minorUnits, 11347n);
  const expense = forecast30Days({ ...input, scenario: { accountId: 'jpy', date: '2028-01-01', kind: 'expense', amountMinor: 50 } });
  assert.equal(expense.scenario.balances.get('jpy').minorUnits, 950);
  assert.throws(() => forecast30Days({ ...input, scenario: { accountId: 'jpy', date: '2028-01-31', kind: 'expense', amountMinor: 50 } }));
});

test('review: accounts left out of the total stay out of the forecast total; latest quote wins', async () => {
  const { forecast30Days } = await import('../src/domain/ledger/forecast-30.ts');
  const { referenceTotal } = await import('../src/domain/ledger/planning.ts');
  const { moneyFromMinorUnits } = await import('../src/domain/ledger/money.ts');
  const accounts = [
    { id: 'a', currency: 'EUR', name: 'A', type: 'asset', archived: false },
    { id: 'b', currency: 'EUR', name: 'B', type: 'asset', archived: false, includeInTotal: 0 },
  ];
  const movements = [
    { id: 'o1', type: 'opening', accountId: 'a', amount: moneyFromMinorUnits(1000, 'EUR'), date: '2026-12-01' },
    { id: 'o2', type: 'opening', accountId: 'b', amount: moneyFromMinorUnits(5000, 'EUR'), date: '2026-12-01' },
  ];
  const result = forecast30Days({ from: '2026-12-03', accounts, movements, recurrences: [], exceptions: [] });
  assert.equal(result.base.referenceTotal.minorUnits, 1000n);
  const quotes = [
    { date: '2026-12-02', currency: 'USD', unitsPerEuro: '2', source: 'manual' },
    { date: '2026-01-02', currency: 'USD', unitsPerEuro: '1', source: 'manual' },
  ];
  assert.equal(referenceTotal([moneyFromMinorUnits(200, 'USD')], quotes).minorUnits, 100n);
});

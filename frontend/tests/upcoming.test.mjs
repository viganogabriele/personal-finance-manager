import assert from 'node:assert/strict';
import test from 'node:test';

import { parseAccountingDate as date } from '../src/domain/ledger/accounting-date.ts';
import { occurrenceHref, upcomingOccurrences } from '../src/features/commitments/upcoming.ts';

const account = (id, currency = 'EUR', extra = {}) => ({ id, name: id, currency, type: 'asset', archived: false, openedOn: date('2026-01-01'), ...extra });
const rule = (id, account_id, kind, starts_on, amount_minor, extra = {}) =>
  ({ id, account_id, name: id, kind, frequency: 'monthly', starts_on: date(starts_on), amount_minor, estimated: 0, ...extra });

const data = {
  accounts: [account('bank'), account('usd', 'USD'), account('old', 'EUR', { archived: true }), account('bond', 'EUR', { kind: 'investment' })],
  recurrences: [
    rule('Affitto', 'bank', 'expense', '2026-01-01', 82500),
    rule('Stipendio', 'bank', 'income', '2026-01-27', 241000),
    rule('Cloud', 'usd', 'expense', '2026-01-18', 299),
    rule('Palestra', 'bank', 'expense', '2026-01-15', 3900, { cadence: 'weekly' }),
    rule('Chiuso', 'old', 'expense', '2026-01-20', 1000),
    rule('Cedola', 'bond', 'income', '2026-01-20', 5000),
  ],
  occurrenceExceptions: [
    { recurrence_id: 'Palestra', date: date('2026-12-17'), amount_minor: null, skipped: 1, movement_id: null },
    { recurrence_id: 'Affitto', date: date('2027-01-01'), amount_minor: 85000, skipped: 0, movement_id: null },
  ],
};

test('upcoming occurrences cover 30 days of open cash accounts, sorted by date', () => {
  const { items, outgoing } = upcomingOccurrences(data, date('2026-12-12'));
  assert.deepEqual(items.map(item => `${item.occurrence.date} ${item.occurrence.rule.name} ${item.amount.minorUnits} ${item.amount.currency}`), [
    '2026-12-18 Cloud -299 USD',
    '2026-12-24 Palestra -3900 EUR',
    '2026-12-27 Stipendio 241000 EUR',
    '2026-12-31 Palestra -3900 EUR',
    '2027-01-01 Affitto -85000 EUR',
    '2027-01-07 Palestra -3900 EUR',
  ]);
  // Skipped occurrence (17 Dec), archived and investment accounts are left out; incomes do not count as outgoing.
  assert.deepEqual([...outgoing], [['USD', 299], ['EUR', 3900 * 3 + 85000]]);
});

test('linked occurrences are no longer upcoming and the window includes today', () => {
  const linked = { ...data, occurrenceExceptions: [{ recurrence_id: 'Cloud', date: date('2026-12-18'), amount_minor: null, skipped: 0, movement_id: 'm1' }] };
  const { items } = upcomingOccurrences(linked, date('2026-12-18'), 1);
  assert.deepEqual(items.map(item => item.occurrence.rule.name), []);
  const { items: today } = upcomingOccurrences(data, date('2026-12-18'), 1);
  assert.deepEqual(today.map(item => item.occurrence.rule.name), ['Cloud']);
});

test('expenses come before incomes on the same day and each item opens its own occurrence', () => {
  const sameDay = { ...data, recurrences: [rule('Stipendio', 'bank', 'income', '2026-12-20', 1000), rule('Luce', 'bank', 'expense', '2026-12-20', 500)] };
  const { items } = upcomingOccurrences(sameDay, date('2026-12-12'));
  assert.deepEqual(items.map(item => item.occurrence.rule.name), ['Luce', 'Stipendio']);
  assert.deepEqual(occurrenceHref(items[0]), {
    pathname: '/forecast', params: { account: 'bank', from: '2026-12-20', occurrence: items[0].occurrence.id },
  });
});

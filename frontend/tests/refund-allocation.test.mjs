import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

import { parseAccountingDate as date } from '../src/domain/ledger/accounting-date.ts';
import { parseMoney } from '../src/domain/ledger/money.ts';
import { allocateRefund, incomeWithoutRefunds, openSharesOldestFirst, shareProgress } from '../src/domain/ledger/reimbursements.ts';
import { LedgerArchive } from '../src/features/local-ledger/archive.ts';
import { flowTotals, monthPeriod } from '../src/features/insights/summary.ts';

const eur = minorUnits => ({ currency: 'EUR', minorUnits });
const expense = (id, day, minorUnits) => ({ id, type: 'expense', date: date(day), accountId: 'card', amount: eur(minorUnits), note: id });
const person = { id: 'p', name: 'Persona demo', preferred_treatment: 'shared' };

test('allocation closes shares in order and reports what is left', () => {
  const shares = [{ id: 'a', remaining: 4620 }, { id: 'b', remaining: 1840 }, { id: 'c', remaining: 39340 }];
  assert.deepEqual(allocateRefund(shares, 5000), { portions: [{ shareId: 'a', minorUnits: 4620 }, { shareId: 'b', minorUnits: 380 }], leftover: 0 });
  assert.deepEqual(allocateRefund(shares, 0).portions, []);
  assert.equal(allocateRefund(shares, 100000).leftover, 100000 - 4620 - 1840 - 39340);
  assert.throws(() => allocateRefund(shares, 1.5));
});

test('open shares come oldest first whatever the order they were saved in', () => {
  const movements = [expense('new', '2026-11-27', 80000), expense('old', '2026-10-02', 4620), expense('mid', '2026-11-05', 1840),
    { ...expense('usd', '2026-09-01', 1000), amount: { currency: 'USD', minorUnits: 1000 } }];
  const share = (expenseId, units) => ({ id: JSON.stringify([expenseId, 'p']), expense_id: expenseId, person_id: 'p', minor_units: units, treatment: 'shared' });
  const data = { people: [person], shares: [share('new', 80000), share('mid', 1840), share('old', 4620), share('usd', 1000)], receipts: [] };
  assert.deepEqual(openSharesOldestFirst(movements, data, 'p', 'EUR').map(row => row.expense_id), ['old', 'mid', 'new']);
  assert.deepEqual(openSharesOldestFirst(movements, data, 'other', 'EUR'), []);
});

test('a 500 euro refund closes the oldest shares, raises the account and leaves Analysis income unchanged', async () => {
  const db = new DatabaseSync(':memory:');
  const archive = new LedgerArchive({
    async execAsync(sql) { db.exec(sql); },
    async getAllAsync(sql, ...params) { return db.prepare(sql).all(...params); },
    async runAsync(sql, ...params) { return db.prepare(sql).run(...params); },
  }, randomUUID);
  await archive.initialize();
  await archive.saveAccount({ id: 'card', name: 'Carta demo', type: 'asset', currency: 'EUR' });
  await archive.saveAccount({ id: 'bank', name: 'Conto demo', type: 'asset', currency: 'EUR' });
  await archive.savePerson({ id: 'p', name: 'Persona demo' });
  const costs = [['e1', '2026-10-02', '46.20'], ['e2', '2026-10-20', '18.40'], ['e3', '2026-11-05', '42.00'], ['e4', '2026-11-27', '800.00']];
  for (const [id, day, amount] of costs) {
    await archive.saveMovement({ id, type: 'expense', date: date(day), accountId: 'card', amount: parseMoney(amount, 'EUR') }, '', '');
    await archive.saveReimbursementShare(id, 'p', parseMoney(amount, 'EUR'));
  }
  const before = await archive.snapshot();
  const incomeBefore = flowTotals(incomeWithoutRefunds(before.entries.map(entry => entry.movement), before.reimbursements), monthPeriod('2026-12'), 'EUR').income;
  const open = openSharesOldestFirst(before.entries.map(entry => entry.movement), before.reimbursements, 'p', 'EUR');
  const { portions, leftover } = allocateRefund(open, 50000);
  assert.equal(leftover, 0);
  assert.deepEqual(portions.map(portion => [portion.shareId, portion.minorUnits]),
    [['["e1","p"]', 4620], ['["e2","p"]', 1840], ['["e3","p"]', 4200], ['["e4","p"]', 39340]]);
  await archive.recordReimbursement({
    payment: { id: 'pay', accountId: 'bank', date: date('2026-12-01'), note: 'Rimborso demo', amount: eur(50000) }, portions,
  });
  const after = await archive.snapshot();
  assert.equal(after.balances.get('bank').minorUnits, 50000);
  const remaining = new Map(shareProgress(after.reimbursements).map(row => [row.expense_id, row.remaining]));
  assert.deepEqual([...remaining], [['e1', 0], ['e2', 0], ['e3', 0], ['e4', 80000 - 39340]]);
  assert.equal(flowTotals(incomeWithoutRefunds(after.entries.map(entry => entry.movement), after.reimbursements), monthPeriod('2026-12'), 'EUR').income.minorUnits,
    incomeBefore.minorUnits);
  db.close();
});

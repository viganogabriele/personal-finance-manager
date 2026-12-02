import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { parseAccountingDate as date } from '../src/domain/ledger/accounting-date.ts';
import { moneyFromMinorUnits } from '../src/domain/ledger/money.ts';
import { incomeWithoutRefunds } from '../src/domain/ledger/reimbursements.ts';
import { allocateReceipt, personPage } from '../src/features/commitments/person.ts';
import { LedgerArchive } from '../src/features/local-ledger/archive.ts';

const shares = [
  { id: 'new', date: '2026-11-27', remaining: 40660 },
  { id: 'old', date: '2026-10-01', remaining: 4620 },
  { id: 'mid', date: '2026-10-20', remaining: 1840 },
];

test('a received amount closes the shares from the oldest and leaves the last one partial', () => {
  const { portions, unassigned } = allocateReceipt(10000, shares, null);
  assert.deepEqual([...portions], [['old', 4620], ['mid', 1840], ['new', 3540]]);
  assert.equal(unassigned, 0);
});

test('ticks and edited amounts change the split; what no share can take is reported', () => {
  assert.deepEqual([...allocateReceipt(5000, shares, new Set(['new', 'mid'])).portions], [['mid', 1840], ['new', 3160]]);
  assert.deepEqual([...allocateReceipt(5000, shares, null, new Map([['new', 3000]])).portions], [['new', 3000], ['old', 2000]]);
  assert.equal(allocateReceipt(60000, shares, null).unassigned, 60000 - 47120);
  assert.equal(allocateReceipt(1000, shares, new Set()).unassigned, 1000);
});

test('a 500 euro repayment closes the shares in order, raises the account and leaves income in the analysis unchanged', async () => {
  const db = new DatabaseSync(':memory:');
  const archive = new LedgerArchive({
    async execAsync(sql) { db.exec(sql); },
    async getAllAsync(sql, ...params) { return db.prepare(sql).all(...params); },
    async runAsync(sql, ...params) { return db.prepare(sql).run(...params); },
  }, randomUUID);
  await archive.initialize();
  await archive.saveAccount({ id: 'bank', name: 'Conto', type: 'asset', currency: 'EUR' });
  await archive.savePerson({ id: 'mom', name: 'Mamma' });
  const eur = minorUnits => moneyFromMinorUnits(minorUnits, 'EUR');
  const spend = (id, day, units, note) => archive.saveMovement({ id, type: 'expense', date: date(day), accountId: 'bank', amount: eur(units), note }, '', '');
  await spend('a', '2026-11-20', 80000, 'Volo');
  await spend('b', '2026-11-01', 20000, 'Cena');
  await spend('c', '2026-11-10', 40000, 'Regalo');
  for (const [id, units] of [['a', 80000], ['b', 20000], ['c', 40000]]) await archive.saveReimbursementShare(id, 'mom', eur(units));
  const before = await archive.snapshot();
  const balance = before.balances.get('bank').minorUnits;
  const incomeBefore = incomeWithoutRefunds(before.entries.map(entry => entry.movement), before.reimbursements).length;

  const page = personPage(before, 'mom', date('2026-12-02'));
  assert.equal(page.owing.get('EUR'), 140000);
  const open = page.open.map(share => ({ id: share.id, date: share.expense.date, remaining: share.remaining }));
  const { portions } = allocateReceipt(50000, open, null);
  await archive.recordReimbursement({
    payment: { id: 'paid', accountId: 'bank', date: date('2026-12-01'), note: 'Rimborso da Mamma', amount: eur(50000) },
    portions: [...portions].map(([shareId, minorUnits]) => ({ shareId, minorUnits })),
  });

  const after = await archive.snapshot();
  assert.equal(after.balances.get('bank').minorUnits, balance + 50000);
  const next = personPage(after, 'mom', date('2026-12-02'));
  assert.deepEqual(next.settled.map(share => share.expense.id), ['b'], 'the oldest expense is closed first');
  assert.deepEqual(next.open.map(share => [share.expense.id, share.remaining]).sort(), [['a', 80000], ['c', 10000]].sort());
  assert.equal(next.owing.get('EUR'), 90000);
  assert.deepEqual(next.receipts.map(row => [row.payment.id, row.amount, row.shares]), [['paid', 50000, 2]]);
  assert.equal(incomeWithoutRefunds(after.entries.map(entry => entry.movement), after.reimbursements).length, incomeBefore);
  db.close();
});

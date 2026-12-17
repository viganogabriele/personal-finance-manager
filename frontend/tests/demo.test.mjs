import assert from 'node:assert/strict';
import test from 'node:test';

import { parseAccountingDate } from '../src/domain/ledger/accounting-date.ts';
import { calendarOccurrences, dayOffset } from '../src/domain/ledger/forecast.ts';
import { interestReceived } from '../src/domain/ledger/investments.ts';
import { matchesExpense } from '../src/domain/ledger/payment-draft.ts';
import { savingsProgress } from '../src/domain/ledger/planning.ts';
import { parseInterestCategories } from '../src/domain/ledger/preferences.ts';
import { shareProgress } from '../src/domain/ledger/reimbursements.ts';
import { demoCsv } from '../src/features/demo/data.mjs';
import { seedDemo } from '../src/features/demo/seed.ts';
import { importFile, openLedger } from './audit-ledger-helpers.mjs';

test('the demo backup restores the connected examples even on the first day of a year', async t => {
  const date = parseAccountingDate('2027-01-01');
  const { archive: temporary } = await openLedger(t);
  const { archive } = await openLedger(t);
  await seedDemo(temporary, date, importFile(demoCsv(new Date(`${date}T12:00:00`))));
  await archive.restoreBackup(await temporary.exportBackup());

  const snapshot = await archive.snapshot();
  const movements = snapshot.entries.map(entry => entry.movement);
  const investments = snapshot.accounts.filter(account => account.kind === 'investment');
  assert.deepEqual(investments.map(account => account.name), ['Buono fruttifero', 'Deposito vincolato', 'ETF Mondo']);
  assert.equal(investments.filter(account => account.maturesOn > date).length, 2);
  for (const account of investments) {
    assert.ok(snapshot.valuations.filter(row => row.account_id === account.id && row.date <= date).length >= 2);
  }
  assert.equal(snapshot.preferences.investments_enabled, '1');
  assert.equal(interestReceived(movements, parseInterestCategories(snapshot.preferences.interest_categories), date).get('EUR'), 1840n);
  assert.ok(snapshot.accounts.find(account => account.name === 'Carta viaggio')?.archived);
  assert.ok(snapshot.categories.find(category => category.name === 'Bagagli')?.archived);
  assert.equal(snapshot.manualRates[0]?.currency, 'USD');
  assert.ok(snapshot.budgets.some(budget => budget.month === '2026-12' && budget.ends_month === '2027-01'));
  assert.ok(snapshot.budgets.some(budget => budget.month === '2027-01'));
  assert.ok(movements.every(movement => movement.date <= date));

  const planning = await archive.planning();
  const movementIndex = new Map(movements.map(movement => [movement.id, movement]));
  assert.equal(planning.goals.length, 2);
  assert.equal(planning.allocations.length, 8);
  for (const goal of planning.goals) {
    const progress = savingsProgress(goal, planning.allocations, movementIndex, 'EUR');
    assert.ok(progress.minorUnits > 0 && progress.minorUnits < goal.target_minor);
  }
  const shares = shareProgress(snapshot.reimbursements);
  assert.ok(shares.some(share => share.received > 0 && share.remaining > 0));
  assert.ok(shares.some(share => share.received > 0 && share.remaining === 0));
  assert.ok(shares.some(share => share.person_id === 'demo-giulia' && share.remaining > 0));
  // P8-02: the shared space "Casa" with three members and one shared account written by two of them.
  assert.deepEqual(snapshot.spaces.map(space => space.name), ['Casa']);
  assert.equal(snapshot.spaceMembers.length, 3);
  assert.equal(snapshot.accounts.find(account => account.id === 'demo-casa').spaceId, 'demo-space-casa');
  assert.equal(snapshot.balances.get('demo-casa').minorUnits, 270000 - 82800);
  assert.deepEqual(new Set(movements.filter(movement => movement.type === 'expense' && movement.accountId === 'demo-casa').map(movement => movement.createdBy)),
    new Set(['demo-member-me', 'demo-member-marta']));
  assert.equal(snapshot.balances.get('demo-loan').minorUnits, 15000);
  assert.equal(snapshot.balances.get('demo-bank').minorUnits, -200000);
  const calendar = calendarOccurrences(snapshot.recurrences, snapshot.occurrenceExceptions, date, dayOffset(date, 31));
  assert.ok(calendar.some(item => item.status === 'linked'));
  assert.ok(calendar.some(item => item.status === 'skipped'));
  assert.ok(calendar.some(item => item.status === 'pending' && item.rule.estimated));
  const pending = (await archive.listDrafts()).filter(draft => draft.status === 'pending');
  assert.equal(pending.length, 2);
  const receipt = pending.find(draft => draft.source === 'receipt');
  assert.ok(receipt && movements.some(movement => matchesExpense(receipt.details, movement)));
  assert.equal((await archive.listMerchantRules())[0]?.categoryName, 'Spesa alimentare');
});

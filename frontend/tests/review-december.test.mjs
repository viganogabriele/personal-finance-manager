// Regression tests for the full-app review of 9 December 2026 (synthetic data only).
import assert from 'node:assert/strict';
import test from 'node:test';

import { parseAccountingDate } from '../src/domain/ledger/accounting-date.ts';
import { parseMoney } from '../src/domain/ledger/money.ts';
import { previewOneMoneyImport } from '../src/features/import-one-money/preview.ts';
import { parseBackup } from '../src/features/local-ledger/backup.ts';
import { mergeArchives } from '../src/features/sync/merge.ts';
import { csvHeader, openLedger } from './audit-ledger-helpers.mjs';

const day = parseAccountingDate('2026-11-10');
const eur = value => parseMoney(value, 'EUR');

async function ledger(t) {
  const { archive } = await openLedger(t);
  await archive.saveAccount({ id: 'cash', name: 'Conto sintetico', type: 'asset', currency: 'EUR' });
  await archive.saveAccount({ id: 'pot', name: 'Risparmio sintetico', type: 'asset', currency: 'EUR' });
  await archive.saveMovement({ id: 'salary', type: 'income', date: day, accountId: 'cash', amount: eur('1000') }, '', 'Stipendio');
  return archive;
}
const remove = async (archive, id) => {
  const snapshot = await archive.snapshot();
  await archive.deleteMovement(id, snapshot.entries.find(entry => entry.movement.id === id).revision, snapshot.generation);
};

test('a movement that paid a due date can be deleted: the due date is open again', async t => {
  const archive = await ledger(t);
  await archive.saveRecurrence({ id: 'rent', account_id: 'cash', name: 'Affitto', kind: 'expense', frequency: 'monthly', starts_on: day, amount_minor: 50000, estimated: 0 });
  await archive.saveMovement({ id: 'paid', type: 'expense', date: day, accountId: 'cash', amount: eur('500') }, '', 'Casa');
  await archive.saveOccurrence({ recurrence_id: 'rent', date: day, amount_minor: null, skipped: 0, movement_id: 'paid' });
  await remove(archive, 'paid');
  const tables = parseBackup(await archive.exportBackup());
  assert.equal(tables.occurrence_exceptions.length, 0);
  assert.equal(tables.movements.some(row => row.id === 'paid'), false);
});

test('a transfer set aside for a goal can be deleted: the goal loses that money', async t => {
  const archive = await ledger(t);
  await archive.saveSavingsGoal('goal', 'Vacanza', 'pot', eur('800'));
  await archive.saveMovement({ id: 'aside', type: 'transfer', date: day, fromAccountId: 'cash', toAccountId: 'pot', fromAmount: eur('100'), toAmount: eur('100') }, '', '');
  await archive.setSavingsAllocation('goal', 'aside', true);
  await remove(archive, 'aside');
  assert.equal(parseBackup(await archive.exportBackup()).savings_allocations.length, 0);
});

test('an income that settled a refund can be deleted: the share is awaited again', async t => {
  const archive = await ledger(t);
  await archive.savePerson({ id: 'p', name: 'Persona prova' });
  await archive.saveMovement({ id: 'dinner', type: 'expense', date: day, accountId: 'cash', amount: eur('40') }, '', 'Cena',
    undefined, undefined, { shares: [{ personId: 'p', amount: eur('20') }] });
  const [share] = (await archive.snapshot()).reimbursements.shares;
  await archive.recordReimbursement({ payment: { id: 'refund', date: day, accountId: 'cash', amount: eur('20'), note: '' }, portions: [{ shareId: share.id, minorUnits: 2000 }] });
  await remove(archive, 'refund');
  const tables = parseBackup(await archive.exportBackup());
  assert.equal(tables.reimbursement_receipts.length, 0);
  assert.equal(tables.reimbursement_shares.length, 1);
});

test('changing the currency of an account moves its payments still to review', async t => {
  const archive = await ledger(t);
  await archive.saveAccount({ id: 'usd', name: 'Dollari sintetici', type: 'asset', currency: 'USD' });
  const amount = parseMoney('10.25', 'USD');
  await archive.captureDraft({ source: 'manual', externalId: 'd1', details: { date: day, amount, accountId: 'usd', merchant: 'Negozio', category: '', note: '' } });
  await assert.rejects(archive.changeAccountCurrency('usd', 'JPY'), /Different decimals/);
  assert.equal((await archive.snapshot()).accounts.find(account => account.id === 'usd').currency, 'USD');
  assert.deepEqual((await archive.listDrafts())[0].details.amount, amount);

  await archive.changeAccountCurrency('usd', 'EUR');
  const [draft] = await archive.listDrafts();
  assert.deepEqual(draft.details.amount, eur('10.25'));
  assert.deepEqual(draft.original.amount, amount);
});

test('the backup text does not change when it goes through a merge with a hand-written rate', async t => {
  const { archive, db } = await openLedger(t);
  await archive.saveAccount({ id: 'usd', name: 'Dollari sintetici', type: 'asset', currency: 'USD' });
  db.prepare("INSERT INTO reference_rates(account_id,date,currency,units_per_eur,source) VALUES(?,?,?,?,'manual')").run('usd', day, 'USD', '1.1');
  const local = await archive.exportBackup();
  assert.equal(parseBackup(local).reference_rates.length, 1);
  assert.equal(mergeArchives(local, local, local), local);
});

test('two devices that record expenses in different categories still merge', async t => {
  const a = await ledger(t);
  const b = (await openLedger(t)).archive;
  const base = await a.exportBackup();
  await b.restoreBackup(base);
  for (const [archive, id, amount] of [[a, 'on-a', '3'], [b, 'on-b', '4']]) {
    await archive.saveMovement({ id, type: 'expense', date: day, accountId: 'cash', amount: eur(amount) }, '', 'Bar');
    await archive.savePreference('last_category_expense', (await archive.snapshot()).categories.find(category => category.name === 'Bar').id);
  }
  const merged = parseBackup(mergeArchives(base, await a.exportBackup(), await b.exportBackup()));
  assert.deepEqual(merged.movements.map(row => row.id).filter(id => id.startsWith('on-')).sort(), ['on-a', 'on-b']);
  assert.equal(merged.categories.filter(row => row.name === 'Bar').length, 1);
  const bar = merged.categories.find(row => row.name === 'Bar').id;
  assert.equal(merged.movements.filter(row => row.category_id === bar && JSON.parse(row.payload).categoryId === bar).length, 2);
  assert.equal(merged.preferences.find(row => row.key === 'last_category_expense').value, bar);
  await b.restoreBackup(mergeArchives(base, await a.exportBackup(), await b.exportBackup()));
});

test('a CSV saved from an Italian spreadsheet keeps its comma decimals', () => {
  const header = csvHeader.replaceAll(',', ';');
  const row = amount => previewOneMoneyImport(`${header}\n01/12/2026;Spesa;Conto;Bar;${amount};EUR;;;;`);
  const ready = row('12,50');
  assert.equal(ready.rows[0].status, 'ready');
  assert.equal(ready.rows[0].movement.amount.minorUnits, 1250);
  assert.notEqual(row('1,250').rows[0].status, 'ready');
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { ArchiveMergeConflict, mergeArchives } from '../src/features/sync/merge.ts';
import { parseBackup } from '../src/features/local-ledger/backup.ts';
import { openLedger, importFile, csvHeader } from './audit-ledger-helpers.mjs';

const eur = minorUnits => ({ currency: 'EUR', minorUnits });
const date = '2026-12-03';

async function pair(t, setup) {
  const { archive: left } = await openLedger(t);
  const { archive: right } = await openLedger(t);
  await left.saveAccountDetails({
    id: 'a', name: 'Conto Corrente', kind: 'investment', description: '', favorite: false, include: true,
    icon: 'chartUp', color: '#A99BFF', balance: eur(0), date, manualRate: '',
  });
  await setup?.(left);
  const base = await left.exportBackup();
  await right.restoreBackup(base);
  return { left, right, base };
}

async function expectConflict({ base, left, right }, table) {
  const a = await left.exportBackup();
  const b = await right.exportBackup();
  for (const [device, server] of [[a, b], [b, a]]) {
    assert.throws(() => mergeArchives(base, device, server),
      error => error instanceof ArchiveMergeConflict && error.tables.includes(table));
  }
}

test('S-01: an offline currency change cannot reinterpret new account amounts', async t => {
  const devices = await pair(t);
  await devices.left.changeAccountCurrency('a', 'JPY');
  await devices.right.saveValuation('a', date, eur(1299));
  await expectConflict(devices, 'account_valuations');
  await devices.right.deleteValuation('a', date);
  await devices.right.saveRecurrence({ id: 'r', account_id: 'a', name: 'Canone', kind: 'expense',
    frequency: 'monthly', amount_minor: 1299, starts_on: date, estimated: 0 });
  await expectConflict(devices, 'recurrences');
});

test('S-02: concurrent balance checks cannot add two adjustments to the same book balance', async t => {
  const devices = await pair(t);
  for (const archive of [devices.left, devices.right]) {
    await archive.balanceAccount({ accountId: 'a', reported: eur(10000), expectedBalance: 0, date, mode: 'adjustment' });
  }
  await expectConflict(devices, 'reconciliations');
});

const csv = csvHeader + '\n03.12.2026,Spesa,Conto Corrente,Cibo,10.00,EUR,10.00,EUR,,Pane';

test('I-01: an optional secondary value cannot mask a repeated debit', async t => {
  const { archive } = await openLedger(t);
  await archive.confirmImport(importFile(csv));
  const simplified = importFile(csv.replace('EUR,10.00,EUR', 'EUR,,'));
  assert.equal((await archive.prepareImport(simplified)).candidates.length, 1);
  assert.equal((await archive.confirmImport(simplified)).written, 0);
  assert.equal((await archive.confirmImport(simplified, [2])).written, 1);
});

test('S-03: independently imported copies of a debit require review across batches', async t => {
  const devices = await pair(t);
  await devices.left.confirmImport(importFile(csv));
  await devices.right.confirmImport(importFile(csv + '\n'));
  await expectConflict(devices, 'import_rows');
});

const details = { date, amount: eur(4200), accountId: 'a', merchant: 'Marta', note: '', category: 'Cibo' };
async function receiptPair(t) {
  let id;
  const devices = await pair(t, async archive => {
    id = await archive.captureDraft({ source: 'receipt', externalId: 'demo', details }, 'local-photo');
  });
  return { ...devices, id };
}

test('S-04: remote confirmation moves a local attachment without uploading it', async t => {
  const { left, right, id } = await receiptPair(t);
  const movement = await right.resolveDraft(id, details);
  await left.applySyncCheckpoint(await left.syncSnapshot(), null, await right.exportBackup());
  assert.equal(await left.receiptPhoto('movement', movement), 'local-photo');
  assert.equal(await left.receiptPhoto('draft', id), undefined);
  assert.ok(!(await left.exportBackup()).includes('local-photo'));
});

test('S-05: remapped category budgets keep their canonical ID and detect conflicting limits', async t => {
  const { base, left, right } = await pair(t);
  const old = await left.createCategory('Cibo', 'expense');
  const current = await right.createCategory('Cibo', 'expense');
  await left.saveBudget('2026-12', eur(5000), old);
  const merged = parseBackup(mergeArchives(base, await left.exportBackup(), await right.exportBackup()));
  assert.equal(merged.budgets[0].id, JSON.stringify(['2026-12', 'EUR', current]));
  await right.saveBudget('2026-12', eur(1000), current);
  await expectConflict({ base, left, right }, 'budgets');
});

test('S-06: identical draft confirmations with independently created categories converge', async t => {
  const { base, left, right, id } = await receiptPair(t);
  await left.resolveDraft(id, details);
  const winner = await right.resolveDraft(id, details);
  const result = parseBackup(mergeArchives(base, await left.exportBackup(), await right.exportBackup()));
  assert.deepEqual(result.movements.map(row => row.id), [winner]);
  assert.equal(result.payment_drafts[0].movement_id, winner);
});

test('S-07: adoption maps each selected interest category separately', async t => {
  let existing;
  const { base, left, right } = await pair(t, async a => { existing = await a.createCategory('Cedole', 'income'); });
  const old = await left.createCategory('Interessi', 'income');
  const current = await right.createCategory('Interessi', 'income');
  await left.savePreference('interest_categories', [old, existing].join(','));
  const result = parseBackup(mergeArchives(base, await left.exportBackup(), await right.exportBackup()));
  assert.equal(result.preferences.find(row => row.key === 'interest_categories').value, [current, existing].join(','));
});

// Regression tests for the security and data audit of 6 December 2026 (synthetic data only).
import assert from 'node:assert/strict';
import test from 'node:test';

import { parseAccountingDate } from '../src/domain/ledger/accounting-date.ts';
import { parseMoney } from '../src/domain/ledger/money.ts';
import { parseReferenceQuote, referenceTotal, withManualQuote } from '../src/domain/ledger/planning.ts';
import { parseBackup } from '../src/features/local-ledger/backup.ts';
import { openLedger } from './audit-ledger-helpers.mjs';

const day = parseAccountingDate('2026-11-10');
const eur = value => parseMoney(value, 'EUR');

async function ledgerWithAccount(t) {
  const ledger = await openLedger(t);
  await ledger.archive.saveAccount({ id: 'cash', name: 'Conto sintetico', type: 'asset', currency: 'EUR' });
  await ledger.archive.saveMovement({ id: 'salary', type: 'income', date: day, accountId: 'cash', amount: eur('1000') }, '', 'Stipendio');
  return ledger;
}
const backupIsValid = async archive => parseBackup(await archive.exportBackup());

test('saving a split expense rolls back the movement and all shares together', async t => {
  const { archive } = await ledgerWithAccount(t);
  await archive.savePerson({ id: 'p', name: 'Prima persona' });
  const expense = { id: 'split', type: 'expense', date: day, accountId: 'cash', amount: eur('20') };
  const shares = [{ personId: 'p', amount: eur('5') }, { personId: 'q', amount: eur('5') }];
  await assert.rejects(archive.saveMovement(expense, '', 'Cena', undefined, undefined, { shares }), /Choose a person/);
  const before = await archive.snapshot();
  assert.equal(before.entries.length, 1);
  assert.equal(before.reimbursements.shares.length, 0);
  assert.equal(before.balances.get('cash').minorUnits, 100000);
  await archive.savePerson({ id: 'q', name: 'Seconda persona' });
  await archive.saveMovement(expense, '', 'Cena', undefined, undefined, { shares });
  const after = await archive.snapshot();
  assert.equal(after.entries.length, 2);
  assert.equal(after.reimbursements.shares.length, 2);
  assert.equal(after.balances.get('cash').minorUnits, 98000);
});

for (const [mode, reported, amount] of [['expense', '950', 5000], ['income', '1020', 2000], ['adjustment', '990', -1000]]) {
  test(`A1: after "Bilancio" as ${mode} the backup is still valid`, async t => {
    const { archive } = await ledgerWithAccount(t);
    await archive.balanceAccount({ accountId: 'cash', reported: eur(reported), expectedBalance: 100000, date: day, mode });
    const tables = await backupIsValid(archive);
    assert.equal(tables.reconciliations.length, 1);
    const fix = (await archive.snapshot()).entries.find(entry => entry.movement.note === (mode === 'adjustment' ? 'Rettifica di riconciliazione' : 'Bilancio'));
    assert.equal(fix.movement.amount.minorUnits, amount);
  });
}

test('A1: the expense booked by "Bilancio" can be deleted, and its record goes with it', async t => {
  const { archive } = await ledgerWithAccount(t);
  await archive.balanceAccount({ accountId: 'cash', reported: eur('950'), expectedBalance: 100000, date: day, mode: 'expense' });
  const snapshot = await archive.snapshot();
  const fix = snapshot.entries.find(entry => entry.movement.note === 'Bilancio');
  await archive.deleteMovement(fix.movement.id, fix.revision, snapshot.generation);
  const tables = await backupIsValid(archive);
  assert.equal(tables.reconciliations.length, 0);
  assert.equal((await archive.snapshot()).balances.get('cash').minorUnits, 100000);
});

test('A1: editing the amount of the "Bilancio" expense drops the stale record; editing the note keeps it', async t => {
  const { archive } = await ledgerWithAccount(t);
  await archive.balanceAccount({ accountId: 'cash', reported: eur('950'), expectedBalance: 100000, date: day, mode: 'expense' });
  let snapshot = await archive.snapshot();
  let fix = snapshot.entries.find(entry => entry.movement.note === 'Bilancio');
  await archive.saveMovement({ ...fix.movement, note: 'Bilancio di novembre' }, '', '', fix.revision, snapshot.generation);
  assert.equal((await backupIsValid(archive)).reconciliations.length, 1);
  snapshot = await archive.snapshot();
  fix = snapshot.entries.find(entry => entry.movement.id === fix.movement.id);
  await archive.saveMovement({ ...fix.movement, amount: eur('60') }, '', '', fix.revision, snapshot.generation);
  assert.equal((await backupIsValid(archive)).reconciliations.length, 0);
});

test('A1: a backup written before the fix, with a "Bilancio" expense, can be read', async t => {
  const { archive } = await ledgerWithAccount(t);
  await archive.balanceAccount({ accountId: 'cash', reported: eur('950'), expectedBalance: 100000, date: day, mode: 'expense' });
  const backup = await archive.exportBackup();
  const restored = await openLedger(t);
  await restored.archive.restoreBackup(backup);
  assert.equal((await restored.archive.snapshot()).balances.get('cash').minorUnits, 95000);
});

test('A2: a currency change that would split an expense from its refund is refused and changes nothing', async t => {
  const { archive } = await ledgerWithAccount(t);
  await archive.saveAccount({ id: 'card', name: 'Carta sintetica', type: 'asset', currency: 'EUR' });
  await archive.saveMovement({ id: 'dinner', type: 'expense', date: day, accountId: 'card', amount: eur('30') }, '', 'Ristoranti');
  await archive.savePerson({ id: 'p', name: 'Persona sintetica' });
  await archive.saveReimbursementShare('dinner', 'p', eur('15'));
  await archive.recordReimbursement({
    payment: { id: 'back', date: day, accountId: 'cash', amount: eur('15'), note: 'Rimborso' },
    portions: [{ shareId: JSON.stringify(['dinner', 'p']), minorUnits: 1500 }],
  });
  await assert.rejects(archive.changeAccountCurrency('card', 'USD'));
  const details = { id: 'card', name: 'Carta sintetica', kind: 'bank', description: '', favorite: false, include: true, icon: 'bank',
    color: '#123456', balance: parseMoney('-30', 'USD'), expectedBalance: -3000, date: day, manualRate: '' };
  await assert.rejects(archive.saveAccountDetails(details));
  const snapshot = await archive.snapshot();
  assert.equal(snapshot.accounts.find(account => account.id === 'card').currency, 'EUR');
  await backupIsValid(archive);
});

test('A2: "Modifica conto" changes the currency and the details in one step', async t => {
  const { archive } = await ledgerWithAccount(t);
  await archive.saveAccountDetails({ id: 'cash', name: 'Conto in dollari', kind: 'bank', description: '', favorite: false, include: true,
    icon: 'bank', color: '#123456', balance: parseMoney('1000', 'USD'), expectedBalance: 100000, date: day, manualRate: '2' });
  const snapshot = await archive.snapshot();
  assert.equal(snapshot.accounts[0].currency, 'USD');
  assert.equal(snapshot.balances.get('cash').currency, 'USD');
  assert.equal(snapshot.manualRates[0].units_per_eur, '2');
  await backupIsValid(archive);
});

test('A3: a rate written by hand keeps counting after a newer ECB quote', () => {
  const manual = parseReferenceQuote('2026-11-10', 'USD', '2', 'manual');
  const ecb = [parseReferenceQuote('2026-11-20', 'USD', '1.10', 'ecb'), parseReferenceQuote('2026-11-20', 'GBP', '0.85', 'ecb')];
  const usd = [{ currency: 'USD', minorUnits: 100000 }];
  assert.equal(referenceTotal(usd, withManualQuote(ecb, manual), 'EUR').minorUnits, 50000n);
  assert.equal(referenceTotal(usd, withManualQuote(ecb, undefined), 'EUR').minorUnits, 90909n);
  // Other currencies keep their ECB quote.
  assert.equal(withManualQuote(ecb, manual).find(quote => quote.currency === 'GBP').unitsPerEuro, '0.85');
});

test('A4: "Modifica conto" measures the adjustment on the balance of the day, not on future movements', async t => {
  const { archive } = await ledgerWithAccount(t);
  await archive.saveMovement({ id: 'rent', type: 'expense', date: parseAccountingDate('2026-11-24'), accountId: 'cash', amount: eur('500') }, '', 'Casa');
  // On the 10th the bank shows 950: 50 € went missing.
  await archive.saveAccountDetails({ id: 'cash', name: 'Conto sintetico', kind: 'bank', description: '', favorite: false, include: true,
    icon: 'bank', color: '#123456', balance: eur('950'), expectedBalance: 100000, date: day, manualRate: '' });
  const snapshot = await archive.snapshot();
  const fix = snapshot.entries.find(entry => entry.movement.type === 'adjustment').movement;
  assert.equal(fix.amount.minorUnits, -5000);
  assert.equal(snapshot.balances.get('cash').minorUnits, 45000);
});

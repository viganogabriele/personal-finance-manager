// Regression tests for the functional bugs found in V2-13 (project-docs/personal-finance-manager/controlli/06-bug-funzionali.md).
import assert from 'node:assert/strict';
import test from 'node:test';

import { currencyDecimals, moneyFromMinorUnits, parseMoney } from '../src/domain/ledger/money.ts';
import { amountInput } from '../src/features/local-ledger/presentation.ts';
import { normalizeAmountInput } from '../src/ui/format.ts';
import { parseAccountingDate } from '../src/domain/ledger/accounting-date.ts';
import { parseBackup } from '../src/features/local-ledger/backup.ts';
import { joinNoteAndTags, noteAndTagsToSave, splitNoteAndTags } from '../src/features/quick-add/note-tags.ts';
import { openLedger } from './audit-ledger-helpers.mjs';
import { incomeWithoutRefunds, ownShareMovements } from '../src/domain/ledger/reimbursements.ts';
import { movementTotals } from '../src/features/insights/movement-list.ts';
import { comparisonPeriod, flowTotals, primaryCurrency } from '../src/features/insights/summary.ts';

const people = [{ id: 'a', name: 'Persona A', preferred_treatment: 'shared' }];
const expense = (id, units, date) => ({ id, type: 'expense', accountId: 'card', date, amount: moneyFromMinorUnits(units, 'EUR') });
const income = (id, units, date) => ({ id, type: 'income', accountId: 'bank', date, amount: moneyFromMinorUnits(units, 'EUR') });

test('B02: Movimenti in quota personale does not subtract a repayment twice from Entrate', () => {
  // 100 € deposit: 30 € repay a dinner, 70 € are real income.
  const movements = [expense('dinner', 6000, '2026-11-02'), income('deposit', 10000, '2026-11-05')];
  const data = {
    people,
    shares: [{ id: 'share', expense_id: 'dinner', person_id: 'a', minor_units: 3000, treatment: 'shared' }],
    receipts: [{ payment_id: 'deposit', share_id: 'share', minor_units: 3000 }],
  };
  const analysisIncome = incomeWithoutRefunds(movements, data).reduce((sum, movement) => sum + movement.amount.minorUnits, 0);
  const totals = movementTotals(ownShareMovements(movements, data), data, 'EUR', true);
  assert.equal(totals.income, BigInt(analysisIncome));
  assert.equal(totals.income, 7000n);
  assert.equal(totals.expense, 3000n);
  // The gross list keeps the split: Entrate + Rimborsi = the deposit.
  const gross = movementTotals(movements, data, 'EUR');
  assert.equal(gross.income + gross.refunds, 10000n);
  assert.equal(gross.refunds, 3000n);
});

test('B03: the headline currency follows "Valuta principale" when an active account uses it', () => {
  const account = (id, currency, archived = false) => ({ id, name: id, currency, type: 'asset', archived });
  const accounts = [account('eur', 'EUR'), account('usd1', 'USD'), account('usd2', 'USD'), account('chf', 'CHF', true)];
  assert.equal(primaryCurrency(accounts), 'USD');
  assert.equal(primaryCurrency(accounts, 'EUR'), 'EUR');
  // A preference no active account uses cannot drive the totals: they would always be zero.
  assert.equal(primaryCurrency(accounts, 'CHF'), 'USD');
  assert.equal(primaryCurrency(accounts, 'GBP'), 'USD');
});

async function ledgerWithAccount(t) {
  const ledger = await openLedger(t);
  await ledger.archive.saveAccount({ id: 'cash', name: 'Conto sintetico', type: 'asset', currency: 'EUR' });
  return ledger;
}
const day = parseAccountingDate('2026-11-10');
const spend = (id, money = '30') => ({ id, type: 'expense', date: day, accountId: 'cash', amount: parseMoney(money, 'EUR'), note: 'nota sintetica' });

test('B05: an expense with a refund still awaited can be deleted (and "Annulla" after saving it works)', async t => {
  const { archive } = await ledgerWithAccount(t);
  await archive.saveMovement(spend('dinner'), '', 'Ristoranti');
  await archive.savePerson({ id: 'p', name: 'Persona sintetica' });
  await archive.saveReimbursementShare('dinner', 'p', parseMoney('15', 'EUR'));
  const before = await archive.snapshot();
  await archive.deleteMovement('dinner', 0, before.generation);
  const after = await archive.snapshot();
  assert.equal(after.entries.length, 0);
  assert.equal(after.reimbursements.shares.length, 0);
  assert.equal(after.balances.get('cash').minorUnits, 0);
});

test('B05: an expense whose refund already arrived stays protected', async t => {
  const { archive } = await ledgerWithAccount(t);
  await archive.saveMovement(spend('dinner'), '', 'Ristoranti');
  await archive.savePerson({ id: 'p', name: 'Persona sintetica' });
  await archive.saveReimbursementShare('dinner', 'p', parseMoney('15', 'EUR'));
  await archive.recordReimbursement({
    payment: { id: 'back', date: day, accountId: 'cash', amount: parseMoney('15', 'EUR'), note: 'Rimborso' },
    portions: [{ shareId: JSON.stringify(['dinner', 'p']), minorUnits: 1500 }],
  });
  await assert.rejects(archive.deleteMovement('dinner', 0, (await archive.snapshot()).generation));
  const after = await archive.snapshot();
  assert.equal(after.entries.length, 2);
  assert.equal(after.reimbursements.shares.length, 1);
});

test('B06: an expense confirmed from "Da rivedere" can be deleted; its draft is closed, not left dangling', async t => {
  const { archive } = await ledgerWithAccount(t);
  const details = { date: day, amount: parseMoney('8.40', 'EUR'), accountId: 'cash', merchant: 'Esercente sintetico', category: 'Spesa', note: '' };
  const id = await archive.captureDraft({ source: 'manual', externalId: 'bozza-sintetica', details });
  const movementId = await archive.resolveDraft(id, details);
  await archive.deleteMovement(movementId, 0, (await archive.snapshot()).generation);
  assert.equal((await archive.snapshot()).entries.length, 0);
  const [draft] = await archive.listDrafts();
  assert.equal(draft.status, 'discarded');
  assert.equal(draft.movementId, null);
  // The archive stays valid for backup and restore.
  parseBackup(await archive.exportBackup());
});

test('B07: renaming a category updates the payments waiting in "Da rivedere", so confirming one does not bring the old name back', async t => {
  const { archive } = await ledgerWithAccount(t);
  const categoryId = await archive.createCategory('Spesa', 'expense');
  const details = { date: day, amount: parseMoney('8.40', 'EUR'), accountId: 'cash', merchant: 'Esercente sintetico', category: 'Spesa', note: '' };
  const id = await archive.captureDraft({ source: 'manual', externalId: 'bozza-sintetica', details });
  await archive.renameCategory(categoryId, 'Supermercato');
  const [draft] = await archive.listDrafts();
  assert.equal(draft.details.category, 'Supermercato');
  const movementId = await archive.resolveDraft(id, draft.details);
  const snapshot = await archive.snapshot();
  assert.deepEqual(snapshot.categories.map(category => category.name), ['Supermercato']);
  assert.equal(snapshot.entries.find(entry => entry.movement.id === movementId).movement.categoryId, categoryId);
});

test('B08: "Bilancio" compares the real balance with the balance of that day, not with movements dated in the future', async t => {
  const { archive } = await ledgerWithAccount(t);
  await archive.saveMovement({ ...spend('salary'), type: 'income', amount: parseMoney('1000', 'EUR') }, '', 'Stipendio');
  // Rent already written down for next week.
  await archive.saveMovement({ ...spend('rent', '200'), date: parseAccountingDate('2026-11-17') }, '', 'Casa');
  // On the 10th the bank shows 990: 10 € went missing.
  await archive.balanceAccount({ accountId: 'cash', reported: parseMoney('990', 'EUR'), expectedBalance: 100000, date: day, mode: 'adjustment' });
  const snapshot = await archive.snapshot();
  const fix = snapshot.entries.find(entry => entry.movement.type === 'adjustment').movement;
  assert.equal(fix.amount.minorUnits, -1000);
  // After the rent the account holds 790, not 990.
  assert.equal(snapshot.balances.get('cash').minorUnits, 79000);
});

test('B09: editing a movement keeps a note with "#" as written, unless the note field is changed', () => {
  const loaded = { note: 'Fattura #12 ristorante', tag: 'lavoro' };
  const shown = joinNoteAndTags(loaded.note, loaded.tag);
  // The old save path turned the note's "#12" into a tag.
  assert.deepEqual(splitNoteAndTags(shown), { note: 'Fattura ristorante', tag: '12 lavoro' });
  assert.deepEqual(noteAndTagsToSave(shown, loaded), loaded);
  // Typing in the field still reads the hashtags.
  assert.deepEqual(noteAndTagsToSave(`${shown} #cena`, loaded), { note: 'Fattura ristorante', tag: '12 lavoro cena' });
  assert.deepEqual(noteAndTagsToSave('Pranzo #amici'), { note: 'Pranzo', tag: 'amici' });
});

test('B11: "vs mese scorso" compares the month in progress with the same days of the previous month', () => {
  assert.deepEqual(comparisonPeriod('2026-12', '2026-12-03'), { from: '2026-11-01', to: '2026-11-03' });
  assert.deepEqual(comparisonPeriod('2026-03', '2026-03-31'), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(comparisonPeriod('2028-03', '2028-03-30'), { from: '2028-02-01', to: '2028-02-29' });
  assert.deepEqual(comparisonPeriod('2027-01', '2027-01-15'), { from: '2026-12-01', to: '2026-12-15' });
  // A finished month is compared with the whole previous month.
  assert.deepEqual(comparisonPeriod('2026-11', '2026-12-03'), { from: '2026-10-01', to: '2026-10-31' });
  // 3 days of December against 30 days of November read as −87 %; against 1–3 November they compare like with like.
  const movements = [
    expense('nov-early', 9000, '2026-11-02'), expense('nov-late', 200000, '2026-11-20'), expense('dec', 10000, '2026-12-02'),
  ];
  const previous = flowTotals(movements, comparisonPeriod('2026-12', '2026-12-03'), 'EUR').expense.minorUnits;
  assert.equal(previous, 9000n);
});

test('B04: editing a budget shows the limit in the local format and saves it back unchanged', () => {
  for (const [minor, currency] of [[123450, 'EUR'], [1234, 'KWD'], [5000, 'JPY'], [100000000, 'EUR']]) {
    const money = moneyFromMinorUnits(minor, currency);
    // The old form text: String(limit / 10 ** decimals) gave "1.234" for 1,234 KWD, which Italian input reads as 1234 or rejects.
    const legacy = String(minor / 10 ** currencyDecimals[currency]);
    for (const language of ['it', 'en']) {
      const shown = amountInput(money, language);
      assert.equal(parseMoney(normalizeAmountInput(shown, language, currency), currency).minorUnits, minor, `${shown} ${language}`);
    }
    if (currency === 'KWD') assert.throws(() => parseMoney(normalizeAmountInput(legacy, 'it', currency), currency));
  }
});

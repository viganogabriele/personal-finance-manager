import { randomUUID } from 'expo-crypto';
import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { moneyFromMinorUnits, parseCurrencyCode } from '@/domain/ledger/money';
import { backupTables, serializeBackup } from '@/features/local-ledger/backup';
import type { BackupTables } from '@/features/local-ledger/backup';
import { getArchiveForProfile } from '@/features/local-ledger/database';
import { today } from '@/features/local-ledger/presentation';
import { runSyncOperation } from '@/features/sync/automatic';
import { demoCsv } from './data.mjs';
import { setProfile } from './profile';
import { readDemoStatus, writeDemoStatus } from './status';

let initialized = false;

export async function enterDemo() {
  if (initialized || await readDemoStatus() === 'ready') {
    setProfile('demo');
    return;
  }
  await loadDemo();
}

const eur = parseCurrencyCode('EUR');
const money = (minorUnits: number) => moneyFromMinorUnits(minorUnits, eur);

export async function loadDemo() {
  initialized = false;
  await writeDemoStatus('loading');
  await runSyncOperation(async () => {
    const archive = await getArchiveForProfile('demo');
    if (!archive) throw new Error('Demo archive unavailable');
    const empty = Object.fromEntries(backupTables.map(table => [table, []])) as unknown as BackupTables;
    await archive.restoreBackup(serializeBackup(empty));
    const input = { id: randomUUID(), name: 'demo-1money.csv', text: demoCsv().replace(/^\uFEFF/, '') };
    const preview = await archive.prepareImport(input);
    if (preview.preview.status !== 'preview' || preview.preview.totals.status !== 'ready') throw new Error('Invalid demo CSV');
    const imported = await archive.confirmImport(input);
    if (imported.invalid || imported.review) throw new Error('Incomplete demo import');
    const snapshot = await archive.snapshot();
    const account = (name: string) => {
      const found = snapshot.accounts.find(item => item.name === name);
      if (!found) throw new Error('Missing demo account');
      return found.id;
    };
    const findMovement = (note: string) => {
      const found = snapshot.entries.find(item => item.movement.note === note)?.movement;
      if (!found) throw new Error('Missing demo movement');
      return found;
    };
    await archive.savePerson({ id: 'demo-luca', name: 'Luca' });
    for (const [expenseNote, paymentNote, amount] of [
      ['Cena per amici', 'Rimborso cena', 9000],
      ['Volo per Luca', 'Rimborso volo', 24000],
      ['Telefono condiviso', 'Quota telefono', 30000],
    ] as const) {
      const expense = findMovement(expenseNote);
      const payment = findMovement(paymentNote);
      await archive.saveReimbursementShare(expense.id, 'demo-luca', money(amount), 'shared');
      await archive.recordReimbursement({ payment: { id: payment.id }, portions: [{ shareId: JSON.stringify([expense.id, 'demo-luca']), minorUnits: amount }] });
    }
    await archive.saveReimbursementShare(findMovement('Weekend con Luca').id, 'demo-luca', money(6000), 'shared');
    // Two older restaurant bills split in half, so "Ha pagato" has several open shares to close from the oldest.
    const ristoranti = snapshot.categories.find(category => category.name === 'Ristoranti' && category.type === 'expense');
    const bills = snapshot.entries.flatMap(entry => entry.movement.type === 'expense' ? [entry.movement] : []).filter(movement => movement.categoryId === ristoranti?.id
      && movement.note !== 'Cena per amici').sort((a, b) => a.date.localeCompare(b.date)).slice(-4, -2);
    for (const bill of bills) await archive.saveReimbursementShare(bill.id, 'demo-luca', money(Math.floor(bill.amount.minorUnits / 2)), 'shared');
    const date = parseAccountingDate(today());
    await archive.openPersonalLoan({ id: 'demo-loan', person: 'Luca', name: 'Prestito a Luca', date, amount: money(20000), type: 'asset', cashAccountId: account('Conto Corrente') });
    await archive.openPersonalLoan({ id: 'demo-bank', person: 'Banca', name: 'Prestito banca', date, amount: money(240000), type: 'liability', cashAccountId: account('Conto Corrente') });
    const month = date.slice(0, 7);
    await archive.saveBudget(month, money(45000), null);
    const food = snapshot.categories.find(category => category.name === 'Spesa alimentare' && category.type === 'expense');
    if (food) await archive.saveBudget(month, money(25000), food.id);
    await archive.saveRecurrence({ id: 'demo-music', account_id: account('Carta'), name: 'Musica', kind: 'expense', frequency: 'monthly', starts_on: date, amount_minor: 1099, estimated: 0, subscription_months: 1 });
    await archive.saveRecurrence({ id: 'demo-video', account_id: account('Carta'), name: 'Video', kind: 'expense', frequency: 'monthly', starts_on: date, amount_minor: 1299, estimated: 0, subscription_months: 1 });
    await writeDemoStatus('ready');
    initialized = true;
    setProfile('demo');
  });
}

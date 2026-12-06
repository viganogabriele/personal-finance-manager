import { randomUUID } from 'expo-crypto';
import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { calculateBalances } from '@/domain/ledger/ledger';
import { moneyFromMinorUnits, parseCurrencyCode } from '@/domain/ledger/money';
import { backupTables, serializeBackup } from '@/features/local-ledger/backup';
import type { BackupTables } from '@/features/local-ledger/backup';
import { getArchiveForProfile } from '@/features/local-ledger/database';
import { fetchReferenceQuotes } from '@/features/local-ledger/ecb-rate';
import { today } from '@/features/local-ledger/presentation';
import { shiftDay } from '@/ui/format';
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
    await archive.savePerson({ id: 'demo-giulia', name: 'Giulia' });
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
    const date = parseAccountingDate(today());
    await archive.openPersonalLoan({ id: 'demo-loan', person: 'Luca', name: 'Prestito a Luca', date, amount: money(20000), type: 'asset', cashAccountId: account('Conto Corrente') });
    await archive.openPersonalLoan({ id: 'demo-bank', person: 'Banca', name: 'Prestito auto', date, amount: money(240000), type: 'liability', cashAccountId: account('Conto Corrente') });

    // The two investments arrive from the CSV as plain accounts: they become investment accounts with written values.
    const shifted = (days: number) => parseAccountingDate(shiftDay(date, days));
    for (const [name, icon, tint] of [['ETF Mondo', 'chartUp', '#A47BFF'], ['Buono fruttifero', 'safe', '#2CCFC0']] as const) {
      const id = account(name);
      const balance = snapshot.balances.get(id) ?? money(0);
      await archive.saveAccountDetails({ id, name, kind: 'investment', description: '', favorite: false, include: true, icon, color: tint,
        balance, expectedBalance: balance.minorUnits, date, manualRate: '' });
    }
    // Values written every quarter: what was paid in by then, grown a little (with an off quarter now and then).
    const deposits = snapshot.entries.map(entry => entry.movement)
      .filter(movement => movement.type === 'transfer' && movement.toAccountId === account('ETF Mondo'));
    for (let back = 1080; back >= 0; back -= 91) {
      const day = shifted(-back);
      const paid = deposits.filter(movement => movement.date <= day).reduce((sum, movement) => sum + (movement.type === 'transfer' ? movement.toAmount.minorUnits : 0), 0);
      if (!paid) continue;
      const years = (1080 - back) / 365;
      const growth = 1 + 0.055 * years + (back % 273 === 0 ? -0.04 : 0.01);
      await archive.saveValuation(account('ETF Mondo'), day, money(Math.round(paid * growth)));
    }
    await archive.saveValuation(account('Buono fruttifero'), shifted(-30), money(214800));
    await archive.saveAccountMaturity(account('Buono fruttifero'), shiftDay(date, 640), money(232000));
    await archive.savePreference('investments_enabled', '1');

    // The dollar account needs a rate to count in the total: today's reference rates when online, otherwise a rate
    // written by hand (and shown as such).
    try {
      await archive.cacheReferenceQuotes(await fetchReferenceQuotes());
    } catch {
      const dollars = snapshot.accounts.find(item => item.name === 'Dollari');
      // The balance of today, the one saveAccountDetails compares with (movements dated later stay out).
      const balance = dollars && calculateBalances(snapshot.accounts,
        snapshot.entries.map(entry => entry.movement).filter(movement => movement.date <= date)).get(dollars.id);
      if (dollars && balance) {
        await archive.saveAccountDetails({ id: dollars.id, name: dollars.name, kind: dollars.kind ?? 'bank', description: '', favorite: false, include: true,
          icon: 'coins', color: '#4CB0FF', balance, expectedBalance: balance.minorUnits, date, manualRate: '1.08' });
      }
    }

    const month = date.slice(0, 7);
    await archive.saveBudget(month, money(160000), null);
    for (const [name, limit] of [['Spesa alimentare', 45000], ['Ristoranti', 15000], ['Svago', 10000], ['Trasporti', 8000], ['Abbigliamento', 10000]] as const) {
      const category = snapshot.categories.find(item => item.name === name && item.type === 'expense');
      if (category) await archive.saveBudget(month, money(limit), category.id);
    }
    const nextDay = (dayOfMonth: number) => {
      const candidate = `${month}-${String(dayOfMonth).padStart(2, '0')}`;
      return parseAccountingDate(candidate >= date ? candidate : `${shiftDay(`${month}-28`, 7).slice(0, 7)}-${String(dayOfMonth).padStart(2, '0')}`);
    };
    for (const [id, name, accountName, amount, dayOfMonth, months] of [
      ['demo-music', 'Musica', 'Carta', 1099, 8, 1], ['demo-video', 'Video', 'Carta', 1299, 12, 1], ['demo-cloud', 'Cloud', 'Carta', 299, 18, 1],
      ['demo-gym', 'Palestra', 'Carta', 3900, 1, 1], ['demo-news', 'Giornale digitale', 'Carta', 7900, 20, 12],
    ] as const) {
      await archive.saveRecurrence({ id, account_id: account(accountName), name, kind: 'expense', frequency: 'monthly', starts_on: nextDay(dayOfMonth),
        amount_minor: amount, estimated: 0, subscription_months: months });
    }
    await archive.saveRecurrence({ id: 'demo-rent', account_id: account('Conto Corrente'), name: 'Affitto', kind: 'expense', frequency: 'monthly',
      starts_on: nextDay(1), amount_minor: 82500, estimated: 0 });
    await archive.saveRecurrence({ id: 'demo-salary', account_id: account('Conto Corrente'), name: 'Stipendio', kind: 'income', frequency: 'monthly',
      starts_on: nextDay(27), amount_minor: 241000, estimated: 0 });
    await archive.saveRecurrence({ id: 'demo-power', account_id: account('Conto Corrente'), name: 'Luce', kind: 'expense', frequency: 'monthly',
      starts_on: nextDay(10), amount_minor: 6500, estimated: 1 });
    await writeDemoStatus('ready');
    initialized = true;
    setProfile('demo');
  });
}

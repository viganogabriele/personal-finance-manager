import { parseAccountingDate } from '../../domain/ledger/accounting-date.ts';
import type { AccountingDate } from '../../domain/ledger/accounting-date.ts';
import { contributedOn } from '../../domain/ledger/investments.ts';
import { moneyFromMinorUnits, parseCurrencyCode } from '../../domain/ledger/money.ts';
import type { ImportFile, LedgerArchive } from '../local-ledger/archive.ts';
import { shiftDay, shiftMonth } from '../../ui/format.ts';

const eur = parseCurrencyCode('EUR');
/** P8-02: the demo shared space and the member this device is in it (kept in the local link after a restore). */
export const demoSpaceId = 'demo-space-casa';
export const demoMemberId = 'demo-member-me';
const money = (minorUnits: number) => moneyFromMinorUnits(minorUnits, eur);

/** Populate a fresh archive using the same operations as the app. */
export async function seedDemo(archive: LedgerArchive, date: AccountingDate, input: ImportFile) {
  const shifted = (days: number) => parseAccountingDate(shiftDay(date, days));
  const imported = await archive.confirmImport(input);
  if (!imported.written || imported.invalid || imported.review || imported.skipped) throw new Error('Incomplete demo import');
  const snapshot = await archive.snapshot();
  const movements = snapshot.entries.map(entry => entry.movement);
  const accountRefs = new Map(snapshot.accounts.map(item => [item.id, item]));
  const account = (name: string) => {
    const found = snapshot.accounts.find(item => item.name === name);
    if (!found) throw new Error(`Missing demo account: ${name}`);
    return found.id;
  };
  const category = (name: string, type: 'expense' | 'income') => {
    const found = snapshot.categories.find(item => item.name === name && item.type === type);
    if (!found) throw new Error(`Missing demo category: ${name}`);
    return found.id;
  };
  const movement = (note: string) => {
    const found = movements.find(item => item.note === note);
    if (!found) throw new Error(`Missing demo movement: ${note}`);
    return found.id;
  };

  const cashId = account('Conto Corrente');
  const cardId = account('Carta');
  const savingsId = account('Risparmi');
  for (const [name, kind, icon, color, description] of [
    ['Conto Corrente', 'bank', 'bank', '#4CB0FF', 'Stipendio e spese di casa'],
    ['Carta', 'card', 'balance', '#A47BFF', 'Carta ricaricabile di tutti i giorni'],
    ['Contanti', 'cash', 'money', '#F6AE4A', 'Portafoglio'],
    ['Risparmi', 'savings', 'savings', '#2CCFC0', 'Accantonamenti e fondo emergenze'],
    ['Dollari', 'bank', 'coins', '#4CB0FF', 'Compensi freelance in USD'],
    ['ETF Mondo', 'investment', 'chartUp', '#A47BFF', 'Piano di accumulo mensile'],
    ['Buono fruttifero', 'investment', 'safe', '#2CCFC0', 'Buono postale con rimborso a scadenza'],
    ['Deposito vincolato', 'investment', 'bank', '#F6AE4A', 'Deposito con interessi trimestrali'],
  ] as const) {
    const id = account(name);
    const balance = snapshot.balances.get(id)!;
    await archive.saveAccountDetails({ id, name, kind, description, favorite: id === cashId || id === cardId, include: true,
      icon, color, balance, expectedBalance: balance.minorUnits, date, manualRate: name === 'Dollari' ? '1.08' : '' });
  }
  await archive.setAccountArchived(account('Carta viaggio'), true);
  await archive.setCategoryArchived(category('Bagagli', 'expense'), true);

  const etfId = account('ETF Mondo');
  for (const [daysAgo, percent] of [[1090, 98], [900, 104], [720, 96], [540, 108], [360, 105], [180, 110], [90, 106], [30, 103], [0, 98]]) {
    const on = shifted(-daysAgo);
    const paid = contributedOn(etfId, movements, accountRefs, on);
    if (paid) await archive.saveValuation(etfId, on, money(Math.round(paid * percent / 100)));
  }
  // P8-04: the brokerage account holds two synthetic ETFs (quantity × price, six decimals) and one dividend.
  await archive.saveSecurity({ id: 'demo-sec-world', accountId: etfId, isin: 'IE00B4L5Y983', name: 'ETF Azionario Globale', currency: 'EUR',
    quantityMicros: 42_350_000, lastPriceMicros: 98_412_300, lastPriceDate: shifted(-1), priceSource: 'manual' });
  await archive.saveSecurity({ id: 'demo-sec-bonds', accountId: etfId, isin: 'IE00B3F81R35', name: 'ETF Obbligazionario Euro', currency: 'EUR',
    quantityMicros: 15_000_000, lastPriceMicros: 121_870_000, lastPriceDate: shifted(-3), priceSource: 'manual' });
  await archive.recordDividend({ id: 'demo-dividend', securityId: 'demo-sec-bonds', date: shifted(-40), amount: money(1845),
    note: 'Dividendo ETF Obbligazionario Euro (IE00B3F81R35)' });
  const bondId = account('Buono fruttifero');
  await archive.saveValuation(bondId, shifted(-180), money(211500));
  await archive.saveValuation(bondId, shifted(-30), money(214800));
  await archive.saveAccountMaturity(bondId, shifted(640), money(232000));
  const depositId = account('Deposito vincolato');
  await archive.saveValuation(depositId, shifted(-180), money(300000));
  await archive.saveValuation(depositId, shifted(0), money(300000));
  await archive.saveAccountMaturity(depositId, shifted(75), money(300000));
  await archive.savePreference('investments_enabled', '1');
  await archive.savePreference('interest_categories', category('Interessi', 'income'));
  await archive.savePreference('default_account', cashId);

  const luca = 'demo-luca';
  const giulia = 'demo-giulia';
  await archive.savePerson({ id: luca, name: 'Luca', color: '#A47BFF' });
  await archive.savePerson({ id: giulia, name: 'Giulia', color: '#2CCFC0' });
  for (const [expenseNote, share, paymentNote, paid] of [
    ['Cena per amici', 9000, 'Rimborso cena', 9000],
    ['Volo per Luca', 24000, 'Rimborso volo', 24000],
    ['Telefono condiviso', 40000, 'Quota telefono', 30000],
  ] as const) {
    const expenseId = movement(expenseNote);
    await archive.saveReimbursementShare(expenseId, luca, money(share), 'shared');
    await archive.recordReimbursement({ payment: { id: movement(paymentNote) }, portions: [{ shareId: JSON.stringify([expenseId, luca]), minorUnits: paid }] });
  }
  await archive.saveReimbursementShare(movement('Weekend con Luca'), luca, money(6000), 'shared');
  await archive.saveReimbursementShare(movement('Brunch con Giulia'), giulia, money(3800), 'shared');

  await archive.openPersonalLoan({ id: 'demo-loan', person: 'Luca', name: 'Prestito a Luca', date: shifted(-45), amount: money(20000), type: 'asset', cashAccountId: cashId });
  await archive.recordLoanSettlement({ id: 'demo-loan-payment', loanId: 'demo-loan', cashAccountId: cashId, date: shifted(-15), amount: money(5000) });
  await archive.openPersonalLoan({ id: 'demo-bank', person: 'Banca', name: 'Prestito auto', date: shifted(-75), amount: money(240000), type: 'liability', cashAccountId: cashId });
  await archive.recordLoanSettlement({ id: 'demo-bank-payment', loanId: 'demo-bank', cashAccountId: cashId, date: shifted(-10), amount: money(40000) });

  const month = date.slice(0, 7);
  const lastMonth = shiftMonth(month, -1);
  await archive.saveBudget(lastMonth, money(175000), null);
  await archive.saveBudget(month, money(160000), null);
  for (const [name, limit] of [['Spesa alimentare', 45000], ['Ristoranti', 15000], ['Svago', 10000], ['Trasporti', 8000], ['Abbigliamento', 10000]] as const) {
    await archive.saveBudget(lastMonth, money(limit), category(name, 'expense'));
  }
  const savingsTransfers = movements.filter(item => item.type === 'transfer' && item.toAccountId === savingsId && item.note === 'Risparmio del mese');
  for (const [id, name, target, transfers] of [
    ['demo-emergency', 'Fondo emergenze', 600000, savingsTransfers.slice(0, 5)],
    ['demo-holiday', 'Vacanze', 220000, savingsTransfers.slice(5, 8)],
  ] as const) {
    await archive.saveSavingsGoal(id, name, savingsId, money(target));
    for (const transfer of transfers) await archive.setSavingsAllocation(id, transfer.id, true);
  }

  const nextDay = (dayOfMonth: number) => {
    const day = String(dayOfMonth).padStart(2, '0');
    const candidate = `${month}-${day}`;
    return parseAccountingDate(candidate > date ? candidate : `${shiftMonth(month, 1)}-${day}`);
  };
  for (const [id, name, amount, dayOfMonth] of [
    ['demo-music', 'Musica', 1099, 8], ['demo-video', 'Video', 1299, 12], ['demo-cloud', 'Cloud', 299, 18],
    ['demo-gym', 'Palestra', 3900, 1],
  ] as const) {
    await archive.saveRecurrence({ id, account_id: cardId, name, kind: 'expense', frequency: 'monthly', starts_on: nextDay(dayOfMonth),
      amount_minor: amount, estimated: 0, subscription_months: 1 });
  }
  await archive.saveRecurrence({ id: 'demo-news', account_id: cardId, name: 'Giornale digitale', kind: 'expense', frequency: 'monthly',
    starts_on: shifted(12), amount_minor: 7900, estimated: 0, subscription_months: 12 });
  await archive.saveRecurrence({ id: 'demo-audiobooks', account_id: cardId, name: 'Audiolibri', kind: 'expense', frequency: 'monthly',
    starts_on: shifted(-90), ends_before: shifted(-30), amount_minor: 999, estimated: 0, subscription_months: 1 });
  await archive.saveRecurrence({ id: 'demo-rent', account_id: cashId, name: 'Affitto', kind: 'expense', frequency: 'monthly',
    starts_on: nextDay(1), amount_minor: 82500, estimated: 0 });
  await archive.saveRecurrence({ id: 'demo-salary', account_id: cashId, name: 'Stipendio', kind: 'income', frequency: 'monthly',
    starts_on: nextDay(27), amount_minor: 323000, estimated: 0 });
  await archive.saveRecurrence({ id: 'demo-power', account_id: cashId, name: 'Luce', kind: 'expense', frequency: 'monthly',
    starts_on: nextDay(10), amount_minor: 6500, estimated: 1 });
  await archive.saveRecurrence({ id: 'demo-scooter', account_id: cashId, name: 'Bollo scooter', kind: 'expense', frequency: 'once',
    starts_on: date, amount_minor: 4500, estimated: 0 });
  await archive.saveOccurrence({ recurrence_id: 'demo-scooter', date, amount_minor: null, skipped: 0, movement_id: movement('Bollo scooter') });
  await archive.saveRecurrence({ id: 'demo-bike', account_id: cardId, name: 'Tagliando bici', kind: 'expense', frequency: 'once',
    starts_on: shifted(6), amount_minor: 4500, estimated: 1 });
  await archive.saveOccurrence({ recurrence_id: 'demo-bike', date: shifted(6), amount_minor: 5400, skipped: 0, movement_id: null });
  await archive.saveOccurrence({ recurrence_id: 'demo-gym', date: nextDay(1), amount_minor: null, skipped: 1, movement_id: null });

  // One receipt split across two categories (P7-02): 80 € = 60 € of food and 20 € for the house.
  await archive.saveMovement({ id: 'demo-split', type: 'expense', accountId: cardId, date: shifted(-2), amount: money(8000), note: 'Supermercato',
    categoryParts: [{ categoryId: category('Spesa alimentare', 'expense'), minorUnits: 6000 }, { categoryId: category('Casa', 'expense'), minorUnits: 2000 }] }, 'spesa', '');

  // Two forecast scenarios (P2-03): a car loan every month and a summer holiday.
  await archive.saveScenario({ id: 'demo-car', name: 'Auto nuova', accountId: cashId, removed: [],
    items: [{ id: 'demo-car-rata', kind: 'expense', name: 'Rata auto', date: shifted(10), amountMinor: 32000, repeat: 'monthly' }] });
  await archive.saveScenario({ id: 'demo-holiday-plan', name: 'Vacanza estiva', accountId: cashId, removed: [],
    items: [{ id: 'demo-holiday-trip', kind: 'expense', name: 'Viaggio', date: shifted(60), amountMinor: 180000, repeat: 'once' }] });

  // P8-02: a shared space "Casa" with Marta. One shared account fed every month by both: a transfer from the private
  // Conto Corrente on this side, Marta's share as an income; groceries and bills recorded by either of them.
  const spaceId = demoSpaceId;
  const createdAt = `${shifted(-95)}T09:00:00.000Z`;
  await archive.saveSpace({ id: spaceId, name: 'Casa', kind: 'shared', createdAt });
  await archive.saveSpaceMember({ spaceId, memberId: demoMemberId, label: 'Andrea', role: 'owner', status: 'active', createdAt });
  await archive.saveSpaceMember({ spaceId, memberId: 'demo-member-marta', label: 'Marta', role: 'editor', status: 'active', createdAt });
  await archive.saveSpaceMember({ spaceId, memberId: 'demo-member-nonna', label: 'Nonna Rita', role: 'viewer', status: 'active', createdAt });
  const casaId = 'demo-casa';
  await archive.saveAccountDetails({ id: casaId, name: 'Conto Casa', kind: 'bank', description: 'Spese di casa con Marta', favorite: false,
    include: true, icon: 'house', color: '#2CCFC0', balance: money(0), date: shifted(-95), manualRate: '' });
  await archive.assignAccountSpace(casaId, spaceId);
  const shared = async (id: string, who: string, movement: Parameters<LedgerArchive['saveMovement']>[0], categoryName = '') => {
    await archive.saveMovement(movement, '', categoryName);
    await archive.setMovementCreator(id, who);
  };
  for (const [index, daysAgo] of [88, 58, 28].entries()) {
    const on = shifted(-daysAgo);
    await shared(`demo-casa-in-${index}`, demoMemberId, { id: `demo-casa-in-${index}`, type: 'transfer', date: on, fromAccountId: cashId,
      toAccountId: casaId, fromAmount: money(45000), toAmount: money(45000), note: 'Quota casa' });
    await shared(`demo-casa-marta-${index}`, 'demo-member-marta', { id: `demo-casa-marta-${index}`, type: 'income', date: on, accountId: casaId,
      amount: money(45000), note: 'Quota di Marta' });
  }
  for (const [index, [daysAgo, amount, categoryName, note, who]] of ([
    [86, 8640, 'Spesa alimentare', 'Spesa settimanale', demoMemberId], [80, 6420, 'Spesa alimentare', 'Mercato', 'demo-member-marta'],
    [74, 9200, 'Casa', 'Bolletta luce', 'demo-member-marta'], [66, 7310, 'Spesa alimentare', 'Spesa settimanale', demoMemberId],
    [52, 5480, 'Spesa alimentare', 'Mercato', 'demo-member-marta'], [45, 4200, 'Casa', 'Detersivi', demoMemberId],
    [38, 11800, 'Casa', 'Bolletta gas', 'demo-member-marta'], [30, 7950, 'Spesa alimentare', 'Spesa settimanale', demoMemberId],
    [21, 3600, 'Ristoranti', 'Pizza a casa', 'demo-member-marta'], [14, 8820, 'Spesa alimentare', 'Spesa settimanale', 'demo-member-marta'],
    [9, 2450, 'Casa', 'Lampadine', demoMemberId], [3, 6930, 'Spesa alimentare', 'Spesa settimanale', demoMemberId],
  ] as const).entries()) {
    await shared(`demo-casa-out-${index}`, who, { id: `demo-casa-out-${index}`, type: 'expense', date: shifted(-daysAgo), accountId: casaId,
      amount: money(amount), note }, categoryName);
  }

  await archive.saveMerchantRule('Mercato del quartiere', category('Spesa alimentare', 'expense'));
  await archive.captureDraft({ source: 'manual', externalId: 'demo-market',
    details: { accountId: cardId, date: shifted(-1), amount: money(2340), merchant: 'Mercato del quartiere', category: '', note: 'Frutta e verdura', tag: 'spesa' } });
  await archive.captureDraft({ source: 'receipt', externalId: 'demo-bakery',
    details: { accountId: account('Contanti'), date, amount: money(680), merchant: 'Panificio del parco', category: 'Spesa alimentare', note: 'Pane e focaccia' } });
}

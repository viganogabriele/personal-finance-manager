import assert from 'node:assert/strict';
import test from 'node:test';

import { interestReceived } from '../src/domain/ledger/investments.ts';
import {
  accountSecuritiesTotalMinor, formatPriceMicros, formatQuantityMicros, isSecuritiesAccount, matchBrokerColumns, normalizeIsin,
  parseBrokerCsv, parsePriceMicros, parseQuantityMicros, planBrokerImport, securityMarketValueMinor, brokerAction, detectNumberFormat,
} from '../src/domain/ledger/securities.ts';
import { fetchSecurityPriceByIsin, quoteToMicros } from '../src/features/investments/market-prices.ts';
import { mergeArchives } from '../src/features/sync/merge.ts';
import { parseBackup } from '../src/features/local-ledger/backup.ts';
import { openLedger } from './audit-ledger-helpers.mjs';

// Synthetic data only: public ETF ISINs, invented quantities and prices.
const WORLD = 'IE00B4L5Y983';
const importOptions = { dividendNote: (name, isin, tax) => `Dividendo ${name} (${isin})${tax ? ` netto ${tax}` : ''}`, costNote: (kind, name) => `${kind} ${name}`, costCategory: kind => (kind === 'tax' ? 'Tasse' : 'Commissioni') };
const BONDS = 'IE00B3F81R35';

async function brokerageAccount(archive, id = 'inv-1', currency = 'EUR') {
  await archive.saveAccountDetails({
    id, name: 'Conto Titoli', kind: 'investment', description: '', favorite: false, include: true,
    icon: 'chartUp', color: '#8A7DFF', balance: { currency, minorUnits: 0 }, date: '2026-01-01', manualRate: '',
  });
}

test('quantities and prices keep six decimals and the value is rounded half-up once (BigInt)', () => {
  assert.equal(normalizeIsin(' ie00b4l5y983 '), WORLD);
  assert.throws(() => normalizeIsin('NOT-AN-ISIN'), { code: 'isin' });

  assert.equal(parseQuantityMicros('12,5'), 12_500_000);
  assert.equal(parseQuantityMicros('12,345'), 12_345_000);
  assert.equal(parseQuantityMicros('0,000001'), 1);
  assert.equal(parseQuantityMicros('12.345', 'en'), 12_345_000);
  assert.equal(parseQuantityMicros('1.234,5'), 1_234_500_000);
  assert.throws(() => parseQuantityMicros('1,1234567'), { code: 'quantity' });
  assert.throws(() => parseQuantityMicros('-3'), { code: 'quantity' });
  assert.equal(formatQuantityMicros(12_345_000), '12,345');
  assert.equal(formatQuantityMicros(1_234_500_000, 'en'), '1,234.5');

  assert.equal(parsePriceMicros('82,1234'), 82_123_400);
  assert.equal(parsePriceMicros('82.1234', 'en'), 82_123_400);
  assert.equal(formatPriceMicros(82_123_400, 'EUR'), '82,1234 €');
  assert.equal(formatPriceMicros(95_400_000, 'EUR'), '95,40 €');
  assert.equal(formatPriceMicros(82_123_400, 'USD', 'en'), '$82.1234');

  // 12.345 × 82.1234 = 1013.808373 EUR → 1013.81
  assert.equal(securityMarketValueMinor(12_345_000, 82_123_400, 'EUR'), 101381);
  // 12.5 × 95.40 = 1192.50
  assert.equal(securityMarketValueMinor(12_500_000, 95_400_000, 'EUR'), 119250);
  // Half a cent rounds up, just below stays down.
  assert.equal(securityMarketValueMinor(1_000_000, 5_000, 'EUR'), 1);
  assert.equal(securityMarketValueMinor(1_000_000, 4_999, 'EUR'), 0);
  // Zero-decimal currency: 3 × 1234.5 JPY = 3703.5 → 3704
  assert.equal(securityMarketValueMinor(3_000_000, 1_234_500_000, 'JPY'), 3704);
  assert.equal(securityMarketValueMinor(1_000_000, null, 'EUR'), null);
});

test('only brokerage accounts hold securities: bonds and deposits with a maturity stay manual (DP4)', () => {
  assert.equal(isSecuritiesAccount({ id: 'a', kind: 'investment', maturesOn: null, maturityMinor: null }), true);
  assert.equal(isSecuritiesAccount({ id: 'b', kind: 'investment', maturesOn: '2028-01-01', maturityMinor: 232000 }), false);
  assert.equal(isSecuritiesAccount({ id: 'c', kind: 'bank' }), false);
  assert.equal(isSecuritiesAccount({ id: 'b', kind: 'investment', maturesOn: '2028-01-01' }, [{ accountId: 'b', archived: false }]), true);
});

test('broker headers match exactly, accents and case ignored, never by substring', () => {
  const italian = matchBrokerColumns(['Data operazione', 'Data valuta', 'ISIN', 'Descrizione', 'Segno', 'Quantità', 'Prezzo', 'Controvalore', 'Divisa']);
  assert.deepEqual(italian, { date: 0, isin: 2, name: 3, action: 4, quantity: 5, price: 6, amount: 7, currency: 8 });

  const typed = matchBrokerColumns(['Data', 'Operazione', 'Titolo', 'ISIN', 'Qta', 'Prezzo unitario', 'Importo', 'Valuta']);
  assert.deepEqual(typed, { date: 0, isin: 3, name: 2, action: 1, quantity: 4, price: 5, amount: 6, currency: 7 });

  const english = matchBrokerColumns(['Trade Date', 'Settlement date', 'ISIN', 'Name', 'Type', 'Quantity', 'Price', 'Total', 'Currency']);
  assert.deepEqual(english, { date: 0, isin: 2, name: 3, action: 4, quantity: 5, price: 6, amount: 7, currency: 8 });

  // "Data valuta" alone is a value date: neither the date of the trade nor the currency.
  const valueDate = matchBrokerColumns(['Data valuta', 'ISIN', 'Tipo', 'Quantità']);
  assert.equal(valueDate.date, -1);
  assert.equal(valueDate.currency, -1);
  const parsed = parseBrokerCsv('Data valuta;ISIN;Tipo;Quantità\n01/02/2026;IE00B4L5Y983;Acquisto;1');
  assert.deepEqual(parsed.missingColumns, ['date']);
  assert.equal(parsed.errors[0].code, 'columns');
});

test('broker CSV parser reads Italian exports with "Data operazione", A/V signs, prices with four decimals', () => {
  const csv = [
    'Data operazione;Data valuta;ISIN;Descrizione;Segno;Quantità;Prezzo;Controvalore;Divisa',
    '10/01/2026;12/01/2026;IE00B4L5Y983;ETF Globale;A;10,5;92,4012;970,21;EUR',
    '15/06/2026;15/06/2026;IE00B4L5Y983;ETF Globale;Dividendo;;;24,50;EUR',
    '20/11/2026;22/11/2026;IE00B4L5Y983;ETF Globale;V;2,5;100,00;-250,00;EUR',
    '21/11/2026;22/11/2026;IE00B4L5Y983;ETF Globale;Giroconto;1;1;1;EUR',
  ].join('\n');
  const parsed = parseBrokerCsv(csv);
  assert.equal(parsed.rows.length, 3);
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.warnings, [{ line: 5, code: 'ignored', detail: 'Giroconto' }]);
  const [buy, dividend, sell] = parsed.rows;
  assert.equal(buy.date, '2026-01-10');
  assert.equal(buy.action, 'buy');
  assert.equal(buy.quantityMicros, 10_500_000);
  assert.equal(buy.priceMicros, 92_401_200);
  assert.equal(buy.amountMinor, 97021);
  assert.equal(dividend.action, 'dividend');
  assert.equal(dividend.amountMinor, 2450);
  assert.equal(sell.action, 'sell');
  assert.equal(sell.quantityMicros, 2_500_000);
  assert.equal(sell.amountMinor, 25000);

  const english = parseBrokerCsv('Trade date,ISIN,Name,Type,Quantity,Price,Currency\n2026-03-02,IE00B3F81R35,Euro Bonds,Buy,3,121.87,EUR');
  assert.equal(english.rows[0].amountMinor, 36561);
  assert.equal(english.rows[0].priceMicros, 121_870_000);
});

test('import plan: other currencies and sales beyond the holding are errors, already imported rows are skipped', () => {
  const parsed = parseBrokerCsv([
    'Data;ISIN;Titolo;Operazione;Quantità;Prezzo;Importo;Valuta',
    '2026-01-10;IE00B4L5Y983;ETF Globale;Acquisto;2;100;200;EUR',
    '2026-01-10;IE00B4L5Y983;ETF Globale;Acquisto;2;100;200;EUR',
    '2026-02-10;US0378331005;Azione USA;Acquisto;1;180;180;USD',
    '2026-03-10;IE00B4L5Y983;ETF Globale;Vendita;5;110;550;EUR',
  ].join('\n'));
  const plan = planBrokerImport({ accountId: 'inv-1', accountCurrency: 'EUR', holdings: [], imported: new Set(), parsed });
  assert.deepEqual(plan.errors.map(issue => [issue.line, issue.code]), [[4, 'currencyMismatch'], [5, 'oversell']]);
  // Two identical rows in one file are two purchases, with distinct fingerprints.
  assert.equal(plan.fresh, 2);
  assert.notEqual(plan.items[0].fingerprint, plan.items[1].fingerprint);

  const again = planBrokerImport({
    accountId: 'inv-1', accountCurrency: 'EUR', holdings: [], imported: new Set(plan.items.map(item => item.fingerprint)),
    parsed: parseBrokerCsv(['Data;ISIN;Titolo;Operazione;Quantità;Prezzo;Importo;Valuta',
      '2026-01-10;IE00B4L5Y983;ETF Globale;Acquisto;2;100;200;EUR', '2026-01-10;IE00B4L5Y983;ETF Globale;Acquisto;2;100;200;EUR'].join('\n')),
  });
  assert.equal(again.fresh, 0);
  assert.equal(again.duplicates, 2);
});

test('broker import is one transaction: all or nothing, and importing the same file twice changes nothing', async t => {
  const { archive } = await openLedger(t);
  await brokerageAccount(archive);
  const note = { dividendNote: (name, isin) => `Dividendo ${name} (${isin})`, costNote: (kind, name) => `${kind} ${name}`, costCategory: kind => (kind === 'tax' ? 'Tasse' : 'Commissioni') };
  const csv = [
    'Data operazione;ISIN;Titolo;Operazione;Quantità;Prezzo;Importo;Valuta',
    '10/01/2026;IE00B4L5Y983;ETF Globale;Acquisto;10,5;92,4012;970,21;EUR',
    '15/06/2026;IE00B4L5Y983;ETF Globale;Dividendo;;;24,50;EUR',
    '20/11/2026;IE00B4L5Y983;ETF Globale;Vendita;2,5;100,1234;250,31;EUR',
    '21/11/2026;IE00B3F81R35;ETF Obbligazioni;Acquisto;3;121,87;365,61;EUR',
  ].join('\n');

  // A broken row refuses the whole file.
  const broken = parseBrokerCsv(`${csv}\n22/11/2026;IE00B3F81R35;ETF Obbligazioni;Acquisto;1;120;120;USD`);
  await assert.rejects(archive.importBrokerRows('inv-1', broken, note), /Broker file has errors/);
  let snap = await archive.snapshot();
  assert.equal(snap.securities.length, 0);
  assert.equal(snap.entries.length, 0);

  const parsed = parseBrokerCsv(csv);
  assert.deepEqual(await archive.importBrokerRows('inv-1', parsed, note), { applied: 4, skipped: 0 });
  snap = await archive.snapshot();
  const world = snap.securities.find(holding => holding.isin === 'IE00B4L5Y983');
  assert.equal(world.quantityMicros, 8_000_000);
  // The latest trade price, kept with four decimals.
  assert.equal(world.lastPriceMicros, 100_123_400);
  assert.equal(world.lastPriceDate, '2026-11-20');
  assert.equal(snap.entries.length, 1);
  assert.equal(snap.entries[0].movement.securityId, world.id);
  assert.equal(snap.entries[0].movement.amount.minorUnits, 2450);
  // 8 × 100.1234 = 800.9872 → 800.99; 3 × 121.87 = 365.61
  assert.equal(accountSecuritiesTotalMinor(snap.securities, 'inv-1', 'EUR'), 80099 + 36561);

  assert.deepEqual(await archive.importBrokerRows('inv-1', parsed, note), { applied: 0, skipped: 4 });
  const after = await archive.snapshot();
  assert.deepEqual(after.securities, snap.securities);
  assert.equal(after.entries.length, 1);

  // A dividend deleted by hand comes back with the next import of the same file; nothing else changes.
  const [dividend] = after.entries;
  await archive.deleteMovement(dividend.movement.id, dividend.revision, after.generation);
  assert.deepEqual(await archive.importBrokerRows('inv-1', parsed, note), { applied: 1, skipped: 3 });
  const restored = await archive.snapshot();
  assert.equal(restored.entries.length, 1);
  assert.equal(restored.securities.find(holding => holding.isin === 'IE00B4L5Y983').quantityMicros, 8_000_000);
});

test('the security link lives in its column: editing a dividend never copies it into the JSON', async t => {
  const { archive, db } = await openLedger(t);
  await brokerageAccount(archive);
  await archive.saveSecurity({ id: 'sec-1', accountId: 'inv-1', isin: WORLD, name: 'ETF Globale', currency: 'EUR',
    quantityMicros: 10_000_000, lastPriceMicros: 100_000_000, lastPriceDate: '2026-12-10', priceSource: 'manual' });
  await archive.recordDividend({ id: 'div-1', securityId: 'sec-1', date: '2026-06-15', amount: { currency: 'EUR', minorUnits: 3250 }, note: 'Dividendo' });

  let snap = await archive.snapshot();
  let entry = snap.entries.find(item => item.movement.id === 'div-1');
  assert.equal(entry.movement.securityId, 'sec-1');
  // The edit screen saves the movement object it received from the snapshot, securityId included.
  await archive.saveMovement({ ...entry.movement, note: 'Dividendo modificato' }, entry.tag, '', entry.revision, snap.generation);
  const [stored] = db.prepare('SELECT payload, security_id FROM movements WHERE id = ?').all('div-1');
  assert.equal(JSON.parse(stored.payload).securityId, undefined);
  assert.equal(stored.security_id, 'sec-1');

  await archive.setMovementSecurity('div-1', null);
  snap = await archive.snapshot();
  entry = snap.entries.find(item => item.movement.id === 'div-1');
  assert.equal(entry.movement.securityId, undefined);
  assert.equal(entry.movement.note, 'Dividendo modificato');

  // A payload written before the fix (securityId inside the JSON) no longer overrides the column.
  db.prepare('UPDATE movements SET payload = ? WHERE id = ?').run(JSON.stringify({ ...JSON.parse(stored.payload), securityId: 'sec-1' }), 'div-1');
  snap = await archive.snapshot();
  assert.equal(snap.entries.find(item => item.movement.id === 'div-1').movement.securityId, undefined);
});

test('dividends linked to a security count once in Interessi; deleting the security keeps them as income', async t => {
  const { archive } = await openLedger(t);
  await brokerageAccount(archive);
  await archive.saveSecurity({ id: 'sec-1', accountId: 'inv-1', isin: WORLD, name: 'ETF Globale', currency: 'EUR',
    quantityMicros: 10_000_000, lastPriceMicros: 100_000_000, lastPriceDate: '2026-12-10', priceSource: 'manual' });
  const interestCat = await archive.createCategory('Cedole', 'income');
  await archive.recordDividend({ id: 'm-div', securityId: 'sec-1', date: '2026-06-15', amount: { currency: 'EUR', minorUnits: 3250 }, note: 'Dividendo ETF' });
  await archive.saveMovement({
    id: 'm-both', type: 'income', date: '2026-09-15', accountId: 'inv-1', categoryId: interestCat,
    amount: { currency: 'EUR', minorUnits: 1750 }, note: 'Cedola',
  }, '', 'Cedole');
  await archive.setMovementSecurity('m-both', 'sec-1');
  await archive.saveMovement({
    id: 'm-int', type: 'income', date: '2026-11-01', accountId: 'inv-1', categoryId: interestCat,
    amount: { currency: 'EUR', minorUnits: 1000 }, note: 'Interessi conto',
  }, '', 'Cedole');

  let snap = await archive.snapshot();
  assert.equal(accountSecuritiesTotalMinor(snap.securities, 'inv-1', 'EUR'), 100000);
  const interestCats = new Set([interestCat]);
  assert.equal(interestReceived(snap.entries.map(e => e.movement), interestCats, '2026-12-31').get('EUR'), 6000n);

  await archive.deleteSecurity('sec-1');
  snap = await archive.snapshot();
  assert.equal(snap.securities.length, 0);
  assert.equal(snap.entries.length, 3);
  assert.ok(snap.entries.every(entry => entry.movement.securityId === undefined));
});

test('backup v25 round trip, v24 and v23 (with shared spaces) restore into the current schema', async t => {
  const { archive } = await openLedger(t);
  await brokerageAccount(archive);
  await archive.saveSecurity({ id: 'sec-1', accountId: 'inv-1', isin: WORLD, name: 'ETF Globale', currency: 'EUR',
    quantityMicros: 12_345_000, lastPriceMicros: 82_123_400, lastPriceDate: '2026-12-10', priceSource: 'manual' });
  await archive.importBrokerRows('inv-1', parseBrokerCsv('Data;ISIN;Titolo;Operazione;Quantità;Prezzo;Importo;Valuta\n2026-06-15;IE00B4L5Y983;ETF Globale;Dividendo;;;24,50;EUR'),
    importOptions);
  const v25 = await archive.exportBackup();
  const backup = JSON.parse(v25);
  assert.equal(backup.version, 25);
  assert.equal(backup.tables.broker_imports.length, 1);

  const { archive: copy } = await openLedger(t);
  await copy.restoreBackup(v25);
  const copied = await copy.snapshot();
  assert.equal(copied.securities[0].lastPriceMicros, 82_123_400);
  assert.equal(copied.brokerImports.length, 1);
  assert.equal(copied.entries[0].movement.securityId, 'sec-1');

  // Version 24: no six-decimal prices, no broker rows. The price comes from minor units.
  const v24 = structuredClone(backup);
  v24.version = 24;
  delete v24.tables.broker_imports;
  v24.tables.securities = v24.tables.securities.map(({ last_price_micros: _micros, ...row }) => row);
  const { archive: older } = await openLedger(t);
  await older.restoreBackup(JSON.stringify(v24));
  const fromV24 = await older.snapshot();
  assert.equal(fromV24.securities[0].lastPriceMicros, 82_120_000);
  assert.equal(fromV24.brokerImports.length, 0);
  assert.equal(fromV24.entries[0].movement.securityId, 'sec-1');

  // Version 23: an archive with shared spaces and no securities, as an older client writes it.
  const { archive: spaces } = await openLedger(t);
  await spaces.saveSpace({ id: 'space-1', name: 'Casa', createdAt: '2026-12-01T10:00:00.000Z' });
  await spaces.saveSpaceMember({ spaceId: 'space-1', memberId: 'member-1', label: 'Membro sintetico', role: 'editor', status: 'active', createdAt: '2026-12-01T10:00:00.000Z' });
  await brokerageAccount(spaces, 'inv-2');
  await spaces.assignAccountSpace('inv-2', 'space-1');
  const v23 = JSON.parse(await spaces.exportBackup());
  assert.equal(v23.version, 23);
  assert.equal('securities' in v23.tables, false);
  assert.equal('broker_imports' in v23.tables, false);
  assert.equal(v23.tables.movements.every(row => !('security_id' in row)), true);
  const { archive: current } = await openLedger(t);
  await current.restoreBackup(JSON.stringify(v23));
  let restored = await current.snapshot();
  assert.equal(restored.spaces.length, 1);
  assert.equal(restored.spaceMembers.length, 1);
  assert.equal(restored.accounts.find(account => account.id === 'inv-2').spaceId, 'space-1');
  assert.equal(restored.securities.length, 0);
  // The restored archive works with the current schema.
  await current.saveSecurity({ id: 'sec-2', accountId: 'inv-2', isin: BONDS, name: 'ETF Obbligazioni', currency: 'EUR',
    quantityMicros: 1_000_000, lastPriceMicros: 121_870_000, lastPriceDate: '2026-12-10', priceSource: 'manual' });
  restored = await current.snapshot();
  assert.equal(restored.securities.length, 1);
  assert.equal(JSON.parse(await current.exportBackup()).version, 25);
});

test('a backup whose dividend points at a missing security is refused with the usual message', async t => {
  const { archive } = await openLedger(t);
  await brokerageAccount(archive);
  await archive.saveSecurity({ id: 'sec-1', accountId: 'inv-1', isin: WORLD, name: 'ETF Globale', currency: 'EUR',
    quantityMicros: 1_000_000, lastPriceMicros: 100_000_000, lastPriceDate: '2026-12-10', priceSource: 'manual' });
  await archive.recordDividend({ id: 'div-1', securityId: 'sec-1', date: '2026-06-15', amount: { currency: 'EUR', minorUnits: 500 }, note: 'Dividendo' });
  const backup = JSON.parse(await archive.exportBackup());
  backup.tables.movements[0].security_id = 'sec-missing';
  assert.throws(() => parseBackup(JSON.stringify(backup)), /Backup contains invalid data/);
  const { archive: other } = await openLedger(t);
  await assert.rejects(other.restoreBackup(JSON.stringify(backup)), /Backup contains invalid data/);
});

test('free price lookup checks the quote currency, converts pence and rounds', async () => {
  assert.equal(quoteToMicros('104.35'), 104_350_000);
  assert.equal(quoteToMicros(104.35), 104_350_000);
  assert.equal(quoteToMicros('82.12345650'), 82_123_457);
  assert.equal(quoteToMicros('82.12345649'), 82_123_456);
  assert.equal(quoteToMicros('NA'), null);

  const base = { isin: WORLD, currency: 'EUR', today: '2026-12-16', provider: 'twelvedata', apiKey: 'chiave-sintetica' };
  const calls = [];
  const twelve = (quote, figi = [{ ticker: 'SWDA', exchCode: 'LN' }, { ticker: 'SWDA', exchCode: 'IM' }]) => async (url, init) => {
    calls.push(String(url));
    if (String(url).includes('openfigi')) {
      assert.equal(init.method, 'POST');
      return { ok: true, json: async () => [{ data: figi }] };
    }
    assert.equal(String(url).includes('isin='), false, 'Twelve Data ISIN lookups are a paid add-on: never used');
    return { ok: true, json: async () => quote };
  };
  // No symbol saved: OpenFIGI (free) gives the euro line on Borsa Italiana.
  assert.deepEqual(await fetchSecurityPriceByIsin({ ...base, fetchImpl: twelve({ close: '104.3456', currency: 'EUR', datetime: '2026-12-15' }) }),
    { ok: true, priceMicros: 104_345_600, date: '2026-12-15', source: 'twelvedata', ticker: 'SWDA:XMIL' });
  assert.ok(calls.some(url => url.includes('symbol=SWDA&mic_code=XMIL')));
  // A symbol typed by the person skips OpenFIGI.
  calls.length = 0;
  await fetchSecurityPriceByIsin({ ...base, ticker: 'IWDA:XAMS', fetchImpl: twelve({ close: '99', currency: 'EUR' }) });
  assert.deepEqual(calls.map(url => url.includes('openfigi')), [false]);
  assert.deepEqual(await fetchSecurityPriceByIsin({ ...base, ticker: 'IWDA', fetchImpl: twelve({ close: '112.10', currency: 'USD' }) }),
    { ok: false, reason: 'currency', quoteCurrency: 'USD' });
  // London quotes in pence: 8215.5 GBp = 82.155 GBP.
  assert.deepEqual(await fetchSecurityPriceByIsin({ ...base, currency: 'GBP', fetchImpl: twelve({ close: '8215.5', currency: 'GBp', datetime: '2026-12-15' }) }),
    { ok: true, priceMicros: 82_155_000, date: '2026-12-15', source: 'twelvedata', ticker: 'SWDA:XLON' });
  assert.deepEqual(await fetchSecurityPriceByIsin({ ...base, fetchImpl: twelve({ status: 'error', code: 404, message: 'symbol not found' }) }), { ok: false, reason: 'notFound' });
  assert.deepEqual(await fetchSecurityPriceByIsin({ ...base, fetchImpl: twelve({ status: 'error', code: 403, message: 'available starting with Grow plan' }) }), { ok: false, reason: 'paidOnly' });
  assert.deepEqual(await fetchSecurityPriceByIsin({ ...base, currency: 'JPY', fetchImpl: twelve({}) }), { ok: false, reason: 'needsTicker' });

  // EODHD: one call (the free search by ISIN), last close and currency of the chosen line.
  const eodhd = async url => {
    assert.ok(String(url).includes('/search/'));
    return { ok: true, json: async () => [{ Code: 'SWDA', Exchange: 'LSE', Currency: 'GBX', previousClose: 8200, previousCloseDate: '2026-12-14' }, { Code: 'EUNL', Exchange: 'XETRA', Currency: 'EUR', previousClose: 99.5, previousCloseDate: '2026-12-14' }] };
  };
  assert.deepEqual(await fetchSecurityPriceByIsin({ ...base, provider: 'eodhd', fetchImpl: eodhd }),
    { ok: true, priceMicros: 99_500_000, date: '2026-12-14', source: 'eodhd', ticker: 'EUNL.XETRA' });
  assert.deepEqual(await fetchSecurityPriceByIsin({ ...base, provider: 'eodhd', currency: 'GBP', fetchImpl: eodhd }),
    { ok: true, priceMicros: 82_000_000, date: '2026-12-14', source: 'eodhd', ticker: 'SWDA.LSE' });
  assert.deepEqual(await fetchSecurityPriceByIsin({ ...base, provider: 'eodhd', currency: 'USD', fetchImpl: eodhd }),
    { ok: false, reason: 'currency', quoteCurrency: 'GBX' });

  assert.deepEqual(await fetchSecurityPriceByIsin({ ...base, apiKey: '', fetchImpl: twelve({}) }), { ok: false, reason: 'noKey' });
  assert.deepEqual(await fetchSecurityPriceByIsin({ ...base, ticker: 'SWDA:XMIL', fetchImpl: async () => { throw new Error('offline'); } }), { ok: false, reason: 'network' });
});

test('withholding and fee lines: never a dividend, signs kept, withholding netted into the dividend, fees booked as expenses', async t => {
  assert.equal(brokerAction('Ritenuta su dividendo'), 'tax');
  assert.equal(brokerAction('Imposta di bollo'), 'tax');
  assert.equal(brokerAction('Withholding tax'), 'tax');
  assert.equal(brokerAction('Commissioni'), 'fee');
  assert.equal(brokerAction('Tobin tax'), 'tax');
  assert.equal(brokerAction('Fee'), 'fee');
  assert.equal(brokerAction('Dividendo'), 'dividend');
  assert.equal(brokerAction('Bonifico in entrata'), null);

  const csv = [
    'Data operazione;ISIN;Titolo;Operazione;Quantità;Prezzo;Importo;Valuta',
    '10/06/2026;IE00B4L5Y983;ETF Globale;Acquisto;10;100,00;1.000,00;EUR',
    '10/06/2026;IE00B4L5Y983;ETF Globale;Commissioni;;;-2,95;EUR',
    '15/06/2026;IE00B4L5Y983;ETF Globale;Dividendo;;;24,50;EUR',
    '15/06/2026;IE00B4L5Y983;ETF Globale;Ritenuta su dividendo;;;-6,37;EUR',
    '30/06/2026;;;Imposta di bollo;;;-5,00;EUR',
    '01/07/2026;;;Bonifico in entrata;;;500,00;EUR',
  ].join('\n');
  const parsed = parseBrokerCsv(csv);
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.warnings, [{ line: 7, code: 'ignored', detail: 'Bonifico in entrata' }]);
  assert.deepEqual(parsed.rows.map(row => [row.action, row.amountMinor]), [['buy', 100000], ['fee', 295], ['dividend', 2450], ['tax', 637], ['tax', 500]]);

  const { archive } = await openLedger(t);
  await brokerageAccount(archive);
  assert.deepEqual(await archive.importBrokerRows('inv-1', parsed, importOptions), { applied: 5, skipped: 0 });
  const snap = await archive.snapshot();
  const movements = snap.entries.map(entry => entry.movement);
  const dividend = movements.find(movement => movement.type === 'income');
  // 24,50 − 6,37 = 18,13 received: that is what Interessi count.
  assert.equal(dividend.amount.minorUnits, 1813);
  assert.ok(dividend.securityId);
  assert.equal(interestReceived(movements, new Set(), '2026-12-31').get('EUR'), 1813n);
  const expenses = movements.filter(movement => movement.type === 'expense').map(movement => movement.amount.minorUnits).sort((a, b) => a - b);
  assert.deepEqual(expenses, [295, 500]);
  const categories = new Map(snap.categories.map(category => [category.id, category.name]));
  assert.deepEqual(movements.filter(movement => movement.type === 'expense').map(movement => categories.get(movement.categoryId)).sort(), ['Commissioni', 'Tasse']);
  assert.deepEqual(await archive.importBrokerRows('inv-1', parsed, importOptions), { applied: 0, skipped: 5 });
  assert.equal((await archive.snapshot()).entries.length, 3);

  // A dividend with a minus sign is refused, never turned into income.
  const negative = parseBrokerCsv('Data;ISIN;Titolo;Operazione;Importo;Valuta\n15/06/2026;IE00B4L5Y983;ETF;Dividendo;-24,50;EUR');
  assert.equal(negative.errors[0].code, 'negativeDividend');
});

test('English exports: dot decimals detected per file, ambiguous dates asked, preamble lines skipped, amounts cross-checked', () => {
  assert.equal(detectNumberFormat(['1,234.50', '99.875'], 'comma'), 'dot');
  assert.equal(detectNumberFormat(['1.234,50'], 'dot'), 'comma');
  assert.equal(detectNumberFormat(['99.875'], 'dot'), 'dot');

  const csv = [
    'Account statement',
    'Generated on 2026-12-01',
    '',
    'Trade Date,ISIN,Name,Type,Quantity,Price,Amount,Currency',
    '03/04/2026,IE00B4L5Y983,Global ETF,Buy,"1,000",99.875,"99,875.00",EUR',
    '03/05/2026,IE00B4L5Y983,Global ETF,Sell,10,101.5,1030.00,EUR',
  ].join('\n');
  const ask = parseBrokerCsv(csv);
  assert.equal(ask.numberFormat, 'dot');
  assert.equal(ask.headerLine, 4);
  assert.equal(ask.dateOrderAmbiguous, true);
  assert.equal(ask.rows.length, 0);
  assert.equal(ask.errors[0].code, 'dateOrder');

  const us = parseBrokerCsv(csv, 'EUR', { dateOrder: 'mdy' });
  assert.deepEqual(us.errors, []);
  assert.deepEqual(us.rows.map(row => [row.date, row.quantityMicros, row.priceMicros, row.amountMinor]), [
    ['2026-03-04', 1_000_000_000, 99_875_000, 9_987_500],
    ['2026-03-05', 10_000_000, 101_500_000, 103_000],
  ]);
  // 1030.00 vs 10 × 101.5 = 1015.00: a little off (fees), noted but not blocking.
  assert.deepEqual(us.warnings.map(issue => [issue.line, issue.code]), [[6, 'amountDiffers']]);
  assert.equal(parseBrokerCsv(csv, 'EUR', { dateOrder: 'dmy' }).rows[0].date, '2026-04-03');

  // A day above 12 settles the order; a total far from quantity × price blocks (a misread file).
  const clear = parseBrokerCsv('Date,ISIN,Type,Quantity,Price,Amount\n12/31/2026,IE00B4L5Y983,Buy,2,10.00,2000.00');
  assert.equal(clear.dateOrder, 'mdy');
  assert.equal(clear.errors[0].code, 'amountMismatch');
  // Italian files keep day/month without asking.
  assert.equal(parseBrokerCsv('Data;ISIN;Operazione;Quantità;Prezzo\n03/04/2026;IE00B4L5Y983;Acquisto;1;10').rows[0].date, '2026-04-03');
});

test('deleting a security keeps its imported dividends remembered: importing the file again never books them twice', async t => {
  const { archive } = await openLedger(t);
  await brokerageAccount(archive);
  const parsed = parseBrokerCsv([
    'Data;ISIN;Titolo;Operazione;Quantità;Prezzo;Importo;Valuta',
    '10/01/2026;IE00B4L5Y983;ETF Globale;Acquisto;2;100;200;EUR',
    '15/06/2026;IE00B4L5Y983;ETF Globale;Dividendo;;;24,50;EUR',
  ].join('\n'));
  await archive.importBrokerRows('inv-1', parsed, importOptions);
  const [holding] = (await archive.snapshot()).securities;
  await archive.deleteSecurity(holding.id);
  assert.deepEqual(await archive.importBrokerRows('inv-1', parsed, importOptions), { applied: 1, skipped: 1 });
  const snap = await archive.snapshot();
  assert.equal(snap.securities.length, 1);
  assert.equal(snap.securities[0].quantityMicros, 2_000_000);
  assert.deepEqual(snap.entries.map(entry => entry.movement.amount.minorUnits), [2450]);
});

test('one holding per ISIN; a file price never overwrites a same-day manual price and is labelled as from the broker', async t => {
  const { archive } = await openLedger(t);
  await brokerageAccount(archive);
  await archive.saveSecurity({ id: 'sec-a', accountId: 'inv-1', isin: WORLD, name: 'ETF', currency: 'EUR', quantityMicros: 1_000_000,
    lastPriceMicros: 90_000_000, lastPriceDate: '2026-06-10', priceSource: 'manual' });
  await assert.rejects(archive.saveSecurity({ id: 'sec-b', accountId: 'inv-1', isin: WORLD, name: 'Doppio', currency: 'EUR', quantityMicros: 1 }), /already in account/);
  await archive.importBrokerRows('inv-1', parseBrokerCsv('Data;ISIN;Titolo;Operazione;Quantità;Prezzo;Valuta\n10/06/2026;IE00B4L5Y983;ETF;Acquisto;1;95;EUR'), importOptions);
  let [holding] = (await archive.snapshot()).securities;
  assert.equal(holding.quantityMicros, 2_000_000);
  assert.equal(holding.lastPriceMicros, 90_000_000);
  assert.equal(holding.priceSource, 'manual');
  await archive.importBrokerRows('inv-1', parseBrokerCsv('Data;ISIN;Titolo;Operazione;Quantità;Prezzo;Valuta\n11/06/2026;IE00B4L5Y983;ETF;Acquisto;1;96,5;EUR'), importOptions);
  [holding] = (await archive.snapshot()).securities;
  assert.equal(holding.lastPriceMicros, 96_500_000);
  assert.equal(holding.priceSource, 'broker');
  assert.equal(JSON.parse(await archive.exportBackup()).tables.securities[0].price_origin, 'broker');
});

test('two devices importing the same broker file before syncing merge without conflict', async t => {
  const { archive } = await openLedger(t);
  await brokerageAccount(archive);
  const common = await archive.exportBackup();
  const parsed = parseBrokerCsv([
    'Data;ISIN;Titolo;Operazione;Quantità;Prezzo;Importo;Valuta',
    '10/01/2026;IE00B4L5Y983;ETF Globale;Acquisto;2;100;200;EUR',
    '15/06/2026;IE00B4L5Y983;ETF Globale;Dividendo;;;24,50;EUR',
    '15/06/2026;IE00B4L5Y983;ETF Globale;Ritenuta;;;-6,37;EUR',
    '30/06/2026;;;Commissioni;;;-1,00;EUR',
  ].join('\n'));
  const device = async () => {
    const { archive: copy } = await openLedger(t);
    await copy.restoreBackup(common);
    await copy.importBrokerRows('inv-1', parsed, importOptions);
    return copy.exportBackup();
  };
  const [phone, laptop] = [await device(), await device()];
  const merged = JSON.parse(mergeArchives(common, phone, laptop));
  assert.equal(merged.tables.securities.length, 1);
  assert.equal(merged.tables.broker_imports.length, 4);
  assert.equal(merged.tables.movements.length, 2);
});

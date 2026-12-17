import assert from 'node:assert/strict';
import test from 'node:test';

import { interestReceived } from '../src/domain/ledger/investments.ts';
import {
  accountSecuritiesTotalMinor, dividendAndInterestTotalMinor, formatQuantityMicros,
  normalizeIsin, parseBrokerCsv, parseQuantityMicros, securityMarketValueMinor,
} from '../src/domain/ledger/securities.ts';
import { fetchSecurityPriceByIsin } from '../src/features/investments/market-prices.ts';
import { openLedger } from './audit-ledger-helpers.mjs';

test('securities valuation uses exact integer arithmetic (quantity × price) and validates ISIN', () => {
  assert.equal(normalizeIsin(' ie00b4l5y983 '), 'IE00B4L5Y983');
  assert.throws(() => normalizeIsin('NOT-AN-ISIN'));

  const qty = parseQuantityMicros('12,5');
  assert.equal(qty, 12_500_000);
  assert.equal(formatQuantityMicros(qty), '12,5');

  // 12.5 shares × 95.40 EUR = 1192.50 EUR = 119250 minor units
  assert.equal(securityMarketValueMinor(qty, 9540), 119250);
  assert.equal(securityMarketValueMinor(qty, null), null);
});

test('dividends linked to a security sum with I7 interest categories without double-counting', async t => {
  const { archive } = await openLedger(t);
  await archive.saveAccountDetails({
    id: 'inv-1', name: 'Conto Titoli', kind: 'investment', description: '', favorite: false, include: true,
    icon: 'chartUp', color: '#8A7DFF', balance: { currency: 'EUR', minorUnits: 0 }, date: '2026-01-01', manualRate: '',
  });
  await archive.saveSecurity({
    id: 'sec-1', accountId: 'inv-1', isin: 'IE00B4L5Y983', name: 'ETF Globale', currency: 'EUR',
    quantityMicros: 10_000_000, lastPriceMinor: 10000, lastPriceDate: '2026-12-10', priceSource: 'manual',
  });
  const interestCat = await archive.createCategory('Cedole', 'income');

  // Dividend linked to security (without interest category)
  await archive.saveMovement({
    id: 'm-div', type: 'income', date: '2026-06-15', accountId: 'inv-1',
    amount: { currency: 'EUR', minorUnits: 3250 }, note: 'Dividendo ETF',
  }, '', '');
  await archive.setMovementSecurity('m-div', 'sec-1');

  // Coupon with BOTH interest category AND security link (must count once!)
  await archive.saveMovement({
    id: 'm-both', type: 'income', date: '2026-09-15', accountId: 'inv-1', categoryId: interestCat,
    amount: { currency: 'EUR', minorUnits: 1750 }, note: 'Cedola BTP',
  }, '', 'Cedole');
  await archive.setMovementSecurity('m-both', 'sec-1');

  // Regular interest without security link
  await archive.saveMovement({
    id: 'm-int', type: 'income', date: '2026-11-01', accountId: 'inv-1', categoryId: interestCat,
    amount: { currency: 'EUR', minorUnits: 1000 }, note: 'Interessi conto',
  }, '', 'Cedole');

  const snap = await archive.snapshot();
  assert.equal(accountSecuritiesTotalMinor(snap.securities, 'inv-1', 'EUR'), 100000);
  const movements = snap.entries.map(e => e.movement);
  const interestCats = new Set([interestCat]);
  assert.equal(dividendAndInterestTotalMinor(movements, interestCats, '2026', 'EUR'), 6000);
  assert.equal(interestReceived(movements, interestCats, '2026-12-31').get('EUR'), 6000n);

  // Backup roundtrip at v24 and restoring v23 backup into v24 archive.
  const v24 = await archive.exportBackup();
  assert.equal(JSON.parse(v24).version, 24);
  const { archive: restored } = await openLedger(t);
  await restored.restoreBackup(v24);
  const restoredSnap = await restored.snapshot();
  assert.equal(restoredSnap.securities.length, 1);
  assert.equal(restoredSnap.securities[0].isin, 'IE00B4L5Y983');
});

test('broker CSV parser imports synthetic European ETF buy, sell and dividend rows', () => {
  const csv = [
    'Data;ISIN;Titolo;Tipo;Quantità;Prezzo;Importo;Valuta',
    '10.01.2026;IE00B4L5Y983;ETF Globale;Acquisto;10,5;92,40;970,20;EUR',
    '15.06.2026;IE00B4L5Y983;ETF Globale;Dividendo;; ;24,50;EUR',
    '20.11.2026;IE00B4L5Y983;ETF Globale;Vendita;2,5;100,00;250,00;EUR',
  ].join('\n');
  const parsed = parseBrokerCsv(csv);
  assert.equal(parsed.errors.length, 0);
  assert.equal(parsed.rows.length, 3);
  assert.equal(parsed.rows[0].action, 'buy');
  assert.equal(parsed.rows[0].quantityMicros, 10_500_000);
  assert.equal(parsed.rows[0].priceMinor, 9240);
  assert.equal(parsed.rows[1].action, 'dividend');
  assert.equal(parsed.rows[1].amountMinor, 2450);
  assert.equal(parsed.rows[2].action, 'sell');
  assert.equal(parsed.rows[2].quantityMicros, 2_500_000);
});

test('on-demand free market price fetcher parses Twelve Data quotes and falls back cleanly on error', async () => {
  const mockFetch = async url => {
    if (String(url).includes('symbol_search')) {
      return { ok: true, json: async () => ({ data: [{ symbol: 'SWDA' }] }) };
    }
    return { ok: true, json: async () => ({ price: '104.35' }) };
  };
  const fetched = await fetchSecurityPriceByIsin({
    isin: 'IE00B4L5Y983', currency: 'EUR', today: '2026-12-16',
    provider: 'twelvedata', apiKey: 'demo-free-key', fetchImpl: mockFetch,
  });
  assert.deepEqual(fetched, { priceMinor: 10435, date: '2026-12-16', source: 'twelvedata', ticker: 'SWDA' });

  // Without API key or on network error, returns null so last saved price stays untouched.
  assert.equal(await fetchSecurityPriceByIsin({
    isin: 'IE00B4L5Y983', currency: 'EUR', today: '2026-12-16',
    provider: 'twelvedata', apiKey: '', fetchImpl: mockFetch,
  }), null);
  assert.equal(await fetchSecurityPriceByIsin({
    isin: 'IE00B4L5Y983', currency: 'EUR', today: '2026-12-16',
    provider: 'twelvedata', apiKey: 'demo-free-key', fetchImpl: async () => { throw new Error('offline'); },
  }), null);
});

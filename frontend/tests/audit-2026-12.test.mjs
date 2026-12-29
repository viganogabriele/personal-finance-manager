import assert from 'node:assert/strict';
import test from 'node:test';

import { parseBrokerCsv, planBrokerImport } from '../src/domain/ledger/securities.ts';
import { validateState } from '../src/domain/ledger/sync-contract.ts';
import { parseBackup, serializeBackup } from '../src/features/local-ledger/backup.ts';
import { parseFrankfurterRates } from '../src/features/local-ledger/ecb-rate.ts';
import { ArchiveMergeConflict, mergeArchives } from '../src/features/sync/merge.ts';
import { detachAccounts } from '../src/features/sync/space-detach.ts';
import { openLedger } from './audit-ledger-helpers.mjs';

const WORLD = 'IE00B4L5Y983';

test('Audit #1: detachAccounts does not rely on structuredClone (Hermes compatibility)', async t => {
  const { archive } = await openLedger(t);
  await archive.saveAccountDetails({
    id: 'acc-1', name: 'Casa', kind: 'bank', description: '', favorite: false, include: true,
    icon: 'home', color: '#6F86FF', balance: { currency: 'EUR', minorUnits: 1000 }, date: '2026-01-01', manualRate: '',
  });
  const tables = parseBackup(await archive.exportBackup());
  const saved = globalThis.structuredClone;
  globalThis.structuredClone = undefined;
  try {
    const detached = detachAccounts(tables, ['acc-1'], {
      spaceId: 'sp-1', memberId: 'mem-1', sharedIds: new Set(), mode: 'leave',
    });
    assert.equal(detached.accounts.size, 1);
  } finally {
    globalThis.structuredClone = saved;
  }
});

test('Audit #2: mergeArchives remaps reimbursement_shares.id and receipts when merging same-name people', async t => {
  const { archive: base } = await openLedger(t);
  await base.saveAccountDetails({
    id: 'acc-1', name: 'Conto', kind: 'bank', description: '', favorite: false, include: true,
    icon: 'bank', color: '#6F86FF', balance: { currency: 'EUR', minorUnits: 10000 }, date: '2026-01-01', manualRate: '',
  });
  const baseText = await base.exportBackup();

  const { archive: deviceA } = await openLedger(t);
  await deviceA.restoreBackup(baseText);
  await deviceA.savePerson({ id: 'person-a', name: 'Marco', color: '#6F86FF' });
  const remoteText = await deviceA.exportBackup();

  const { archive: deviceB } = await openLedger(t);
  await deviceB.restoreBackup(baseText);
  await deviceB.savePerson({ id: 'person-b', name: 'Marco', color: '#A47BFF' });
  await deviceB.saveMovement({
    id: 'exp-1', type: 'expense', accountId: 'acc-1', date: '2026-01-05',
    amount: { currency: 'EUR', minorUnits: 2000 },
  }, '', '', undefined, 0, { shares: [{ personId: 'person-b', amount: { currency: 'EUR', minorUnits: 1000 } }] });
  await deviceB.recordReimbursement({
    payment: { id: 'pay-1', date: '2026-01-06', accountId: 'acc-1', amount: { currency: 'EUR', minorUnits: 600 }, note: '' },
    portions: [{ shareId: JSON.stringify(['exp-1', 'person-b']), minorUnits: 600 }],
  });
  const localText = await deviceB.exportBackup();

  const merged = parseBackup(mergeArchives(baseText, localText, remoteText));
  assert.equal(merged.people.length, 1);
  assert.equal(merged.reimbursement_shares.length, 1);
  assert.equal(merged.reimbursement_shares[0].person_id, 'person-a');
  assert.equal(merged.reimbursement_shares[0].id, JSON.stringify(['exp-1', 'person-a']));
  assert.equal(merged.reimbursement_receipts.length, 1);
  assert.equal(merged.reimbursement_receipts[0].share_id, JSON.stringify(['exp-1', 'person-a']));
});

test('Audit #3: changing investment account currency updates securities currency or blocks on decimal mismatch', async t => {
  const { archive } = await openLedger(t);
  await archive.saveAccountDetails({
    id: 'inv-1', name: 'Titoli', kind: 'investment', description: '', favorite: false, include: true,
    icon: 'chartUp', color: '#6F86FF', balance: { currency: 'EUR', minorUnits: 0 }, date: '2026-01-01', manualRate: '',
  });
  await archive.saveSecurity({
    id: 'sec-1', accountId: 'inv-1', isin: WORLD, name: 'ETF Mondo',
    quantityMicros: 2_000_000, lastPriceMicros: 100_000_000, lastPriceDate: '2026-01-02',
    lastPriceSource: 'manual', currency: 'EUR',
  });

  // Changing to different decimal count (EUR -> JPY) must be blocked when securities exist.
  await assert.rejects(() => archive.changeAccountCurrency('inv-1', 'JPY'), /Different decimals/);

  // Changing to same decimal count (EUR -> USD) updates securities currency too.
  await archive.changeAccountCurrency('inv-1', 'USD');
  const snap = await archive.snapshot();
  assert.equal(snap.accounts.find(a => a.id === 'inv-1')?.currency, 'USD');
  assert.equal(snap.securities.find(s => s.id === 'sec-1')?.currency, 'USD');
});

test('Audit #11: editing a dividend movement into expense or another account clears security_id', async t => {
  const { archive } = await openLedger(t);
  await archive.saveAccountDetails({
    id: 'inv-1', name: 'Titoli', kind: 'investment', description: '', favorite: false, include: true,
    icon: 'chartUp', color: '#6F86FF', balance: { currency: 'EUR', minorUnits: 0 }, date: '2026-01-01', manualRate: '',
  });
  await archive.saveAccountDetails({
    id: 'bank-1', name: 'Conto', kind: 'bank', description: '', favorite: false, include: true,
    icon: 'bank', color: '#6F86FF', balance: { currency: 'EUR', minorUnits: 5000 }, date: '2026-01-01', manualRate: '',
  });
  await archive.saveSecurity({
    id: 'sec-1', accountId: 'inv-1', isin: WORLD, name: 'ETF Mondo',
    quantityMicros: 2_000_000, lastPriceMicros: 100_000_000, lastPriceDate: '2026-01-02',
    lastPriceSource: 'manual', currency: 'EUR',
  });
  await archive.recordDividend({
    id: 'div-1', securityId: 'sec-1', date: '2026-02-01',
    amount: { currency: 'EUR', minorUnits: 1200 }, note: 'Div',
  });
  const beforeTables = parseBackup(await archive.exportBackup());
  assert.equal(beforeTables.movements.find(m => m.id === 'div-1')?.security_id, 'sec-1');
  const before = (await archive.snapshot()).entries.find(m => m.movement.id === 'div-1');

  // Moving the dividend to another account must clear security_id.
  await archive.saveMovement({
    id: 'div-1', type: 'income', accountId: 'bank-1', date: '2026-02-01',
    amount: { currency: 'EUR', minorUnits: 1200 },
  }, '', '', before.revision);
  const afterTables = parseBackup(await archive.exportBackup());
  assert.equal(afterTables.movements.find(m => m.id === 'div-1')?.security_id, null);

  // Turning a dividend into an expense on the same investment account must also clear security_id.
  await archive.recordDividend({
    id: 'div-2', securityId: 'sec-1', date: '2026-02-02',
    amount: { currency: 'EUR', minorUnits: 800 }, note: 'Div 2',
  });
  const before2 = (await archive.snapshot()).entries.find(m => m.movement.id === 'div-2');
  await archive.saveMovement({
    id: 'div-2', type: 'expense', accountId: 'inv-1', date: '2026-02-02',
    amount: { currency: 'EUR', minorUnits: 800 },
  }, '', '', before2.revision);
  const afterTables2 = parseBackup(await archive.exportBackup());
  assert.equal(afterTables2.movements.find(m => m.id === 'div-2')?.security_id, null);
});

test('Audit #12: mergeArchives flags conflict when one device changes currency and the other edits forecast_scenarios', async t => {
  const { archive: base } = await openLedger(t);
  await base.saveAccountDetails({
    id: 'acc-1', name: 'Conto', kind: 'bank', description: '', favorite: false, include: true,
    icon: 'bank', color: '#6F86FF', balance: { currency: 'EUR', minorUnits: 0 }, date: '2026-01-01', manualRate: '',
  });
  const baseText = await base.exportBackup();

  const { archive: deviceA } = await openLedger(t);
  await deviceA.restoreBackup(baseText);
  await deviceA.changeAccountCurrency('acc-1', 'JPY');
  const remoteText = await deviceA.exportBackup();

  const { archive: deviceB } = await openLedger(t);
  await deviceB.restoreBackup(baseText);
  await deviceB.saveScenario({
    id: 'sc-1', name: 'Viaggio', accountId: 'acc-1', removed: [],
    items: [{ id: 'it-1', kind: 'expense', repeat: 'once', name: 'Volo', amountMinor: 50000, date: '2026-06-01' }],
  });
  const localText = await deviceB.exportBackup();

  assert.throws(() => mergeArchives(baseText, localText, remoteText), ArchiveMergeConflict);
});

test('Audit #13: updateMovementMetadata rejects privateTransfer movements', async t => {
  const { archive } = await openLedger(t);
  await archive.saveAccountDetails({
    id: 'acc-1', name: 'Casa', kind: 'bank', description: '', favorite: false, include: true,
    icon: 'home', color: '#6F86FF', balance: { currency: 'EUR', minorUnits: 5000 }, date: '2026-01-01', manualRate: '',
  });
  const tables = parseBackup(await archive.exportBackup());
  tables.movements.push({
    id: 'pt-1', account_id: 'acc-1', other_account_id: null, category_id: null,
    payload: JSON.stringify({
      id: 'pt-1', type: 'income', accountId: 'acc-1', date: '2026-01-05',
      amount: { currency: 'EUR', minorUnits: 1000 }, privateTransfer: true,
    }),
    tag: '', revision: 1, created_by: 'other-member', security_id: null,
  });
  await archive.restoreBackup(serializeBackup(tables));
  const snap = await archive.snapshot();

  await assert.rejects(
    () => archive.updateMovementMetadata([{ id: 'pt-1', revision: 1 }], { tag: 'test' }, snap.generation),
    /cannot be edited/i,
  );
});

test('Audit #14: broker CSV rejects negative buy qty/price and nets multiple same-day dividends cleanly', () => {
  const bad = parseBrokerCsv([
    'Data;ISIN;Titolo;Operazione;Quantità;Prezzo;Importo;Valuta',
    `2026-01-10;${WORLD};ETF;Acquisto;-2;100;200;EUR`,
    `2026-01-11;${WORLD};ETF;Acquisto;2;-100;200;EUR`,
  ].join('\n'));
  assert.equal(bad.rows.length, 0);
  assert.equal(bad.errors.length, 2);

  const sameDay = parseBrokerCsv([
    'Data;ISIN;Titolo;Operazione;Quantità;Prezzo;Importo;Valuta',
    `2026-06-15;${WORLD};ETF;Dividendo;;;10,00;EUR`,
    `2026-06-15;${WORLD};ETF;Ritenuta;;;2,60;EUR`,
    `2026-06-15;${WORLD};ETF;Dividendo;;;30,00;EUR`,
    `2026-06-15;${WORLD};ETF;Ritenuta;;;7,80;EUR`,
  ].join('\n'));
  const plan = planBrokerImport({
    accountId: 'inv-1', accountCurrency: 'EUR', holdings: [], imported: new Set(), parsed: sameDay,
  });
  assert.deepEqual(plan.errors, []);
  const divs = plan.items.filter(i => i.row.action === 'dividend');
  assert.equal(divs[0].taxMinor, 260);
  assert.equal(divs[1].taxMinor, 780);

  // Descending order and equal dividends must still pair one tax per dividend.
  const descending = parseBrokerCsv([
    'Data;ISIN;Titolo;Operazione;Quantità;Prezzo;Importo;Valuta',
    `2026-06-15;${WORLD};ETF;Dividendo;;;30,00;EUR`,
    `2026-06-15;${WORLD};ETF;Ritenuta;;;7,80;EUR`,
    `2026-06-15;${WORLD};ETF;Dividendo;;;10,00;EUR`,
    `2026-06-15;${WORLD};ETF;Ritenuta;;;2,60;EUR`,
  ].join('\n'));
  const descPlan = planBrokerImport({
    accountId: 'inv-1', accountCurrency: 'EUR', holdings: [], imported: new Set(), parsed: descending,
  });
  assert.deepEqual(descPlan.errors, []);
  const descDivs = descPlan.items.filter(i => i.row.action === 'dividend');
  assert.equal(descDivs[0].taxMinor, 780);
  assert.equal(descDivs[1].taxMinor, 260);

  // Single dividend with two withholdings (foreign + domestic) still nets both onto it.
  const doubleTax = parseBrokerCsv([
    'Data;ISIN;Titolo;Operazione;Quantità;Prezzo;Importo;Valuta',
    `2026-06-15;${WORLD};ETF;Dividendo;;;100,00;EUR`,
    `2026-06-15;${WORLD};ETF;Ritenuta;;;15,00;EUR`,
    `2026-06-15;${WORLD};ETF;Ritenuta;;;22,10;EUR`,
  ].join('\n'));
  const doublePlan = planBrokerImport({
    accountId: 'inv-1', accountCurrency: 'EUR', holdings: [], imported: new Set(), parsed: doubleTax,
  });
  assert.deepEqual(doublePlan.errors, []);
  assert.equal(doublePlan.items.find(i => i.row.action === 'dividend')?.taxMinor, 3710);
});

test('Audit #29: deleteCategory removes associated merchant_rules instead of failing with FK error', async t => {
  const { archive } = await openLedger(t);
  await archive.saveAccountDetails({
    id: 'acc-1', name: 'Conto', kind: 'bank', description: '', favorite: false, include: true,
    icon: 'bank', color: '#6F86FF', balance: { currency: 'EUR', minorUnits: 5000 }, date: '2026-01-01', manualRate: '',
  });
  await archive.saveMovement({
    id: 'exp-1', type: 'expense', accountId: 'acc-1', date: '2026-01-05',
    amount: { currency: 'EUR', minorUnits: 500 }, merchant: 'Bar Centrale',
  }, '', 'Caffè', undefined, 0, { rememberMerchant: true });
  const snap = await archive.snapshot();
  const cat = snap.categories.find(c => c.name === 'Caffè');
  const mov = snap.entries.find(m => m.movement.id === 'exp-1');
  await archive.deleteMovement('exp-1', mov.revision);

  await archive.deleteCategory(cat.id);
  const after = await archive.snapshot();
  assert.equal(after.categories.some(c => c.id === cat.id), false);
  assert.notEqual(after.preferences.last_category_expense, cat.id);
});

test('Audit #30: parseFrankfurterRates skips a single malformed rate instead of aborting the batch', () => {
  const quotes = parseFrankfurterRates([
    { base: 'EUR', quote: 'USD', date: '2026-03-01', rate: 1.085 },
    { base: 'EUR', quote: 'JPY', date: '2026-03-01', rate: 1e-12 },
  ]);
  assert.equal(quotes.length, 1);
  assert.equal(quotes[0].currency, 'USD');
});

test('Audit #31: sync-contract validateState accepts receipt draft source', () => {
  assert.doesNotThrow(() => validateState({
    schemaVersion: 1,
    accounts: [],
    categories: [],
    movements: [],
    drafts: [{
      id: 'd-1', source: 'receipt', externalId: 'rcpt-1', status: 'pending',
      createdAt: '2026-01-01T10:00:00.000Z', movementId: null, revision: 1,
      details: {
        amount: { currency: 'EUR', minorUnits: 500 },
        date: '2026-01-01', merchant: 'Bar', category: '', accountId: null, note: '',
      },
    }],
  }));
});

test('Audit #4: Android system plugin disables android:allowBackup', async () => {
  const { addShareIntentFilters } = await import('../plugins/with-android-system.js');
  const manifest = { manifest: { application: [{ $: {}, activity: [{ $: { 'android:name': '.MainActivity' } }] }] } };
  const result = addShareIntentFilters(manifest);
  assert.equal(result.manifest.application[0].$['android:allowBackup'], 'false');
});

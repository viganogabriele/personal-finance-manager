import assert from 'node:assert/strict';
import test from 'node:test';

import { moneyFromMinorUnits } from '../src/domain/ledger/money.ts';
import { openLedger } from './audit-ledger-helpers.mjs';

function details(overrides = {}) {
  return {
    id: 'titoli', name: 'Conto titoli', kind: 'investment', description: '', favorite: false, include: true,
    icon: 'chartUp', color: '#A99BFF', balance: moneyFromMinorUnits(420000, 'EUR'), date: '2026-12-03', manualRate: '', ...overrides,
  };
}

test('an investment account keeps its kind, balance and type through backup and restore (I1)', async t => {
  const { archive } = await openLedger(t);
  await archive.saveAccountDetails(details());
  const first = (await archive.snapshot()).accounts.find(account => account.id === 'titoli');
  assert.equal(first.kind, 'investment');
  assert.equal(first.type, 'asset');

  const backup = await archive.exportBackup();
  const other = await openLedger(t);
  await other.archive.restoreBackup(backup);
  const restored = await other.archive.snapshot();
  assert.equal(restored.accounts.find(account => account.id === 'titoli').kind, 'investment');
  assert.equal(restored.balances.get('titoli').minorUnits, 420000);
});

import { investmentSummary, investmentValue, timeUntil, basisPoints } from '../src/domain/ledger/investments.ts';
import { parseBackup, serializeBackup, backupColumns } from '../src/features/local-ledger/backup.ts';

const eur = minor => moneyFromMinorUnits(minor, 'EUR');
const transferIn = (id, toAccountId, minor, date) => ({ id, type: 'transfer', fromAccountId: 'banca', toAccountId,
  fromAmount: eur(minor), toAmount: eur(minor), date });

async function ledgerWithInvestment(t) {
  const ledger = await openLedger(t);
  await ledger.archive.saveAccountDetails(details({ id: 'banca', name: 'Conto corrente', kind: 'bank', balance: eur(1000000) }));
  await ledger.archive.saveAccountDetails(details({ balance: eur(0) }));
  return ledger;
}

test('invalid investment maturity rolls back the new account, opening balance and first valuation', async t => {
  const { archive } = await openLedger(t);
  const investment = { value: eur(480000), maturesOn: '2029-12-31', maturity: eur(500000) };
  await assert.rejects(archive.saveAccountDetails(details({ investment: { ...investment, maturity: eur(-1) } })), /Invalid maturity amount/);
  const empty = await archive.snapshot();
  assert.equal(empty.accounts.length, 0);
  assert.equal(empty.entries.length, 0);
  assert.equal(empty.valuations.length, 0);
  assert.equal(empty.preferences.investments_enabled, undefined);
  await archive.saveAccountDetails(details({ investment }));
  const saved = await archive.snapshot();
  assert.equal(saved.accounts[0].maturityMinor, 500000);
  assert.equal(saved.balances.get('titoli').minorUnits, 420000);
  assert.equal(saved.valuations[0].value_minor, 480000);
  assert.equal(saved.preferences.investments_enabled, '1');
});

test('a change in decimal precision rejects dependent amounts even on an empty account', async t => {
  const { archive } = await openLedger(t);
  const changeToYen = id => archive.changeAccountCurrency(id, 'JPY');
  for (const id of ['recurring', 'valuation', 'maturity', 'empty']) await archive.saveAccountDetails(details({ id, balance: eur(0) }));
  await archive.saveRecurrence({ id: 'renewal', account_id: 'recurring', name: 'Canone sintetico',
    kind: 'expense', frequency: 'monthly', amount_minor: 1299, starts_on: '2026-12-03', estimated: 0 });
  await archive.saveValuation('valuation', '2026-12-03', eur(1299));
  await archive.saveAccountMaturity('maturity', null, eur(1299));
  for (const id of ['recurring', 'valuation', 'maturity']) await assert.rejects(changeToYen(id), /Different decimals/);
  await archive.changeAccountCurrency('recurring', 'USD');
  await assert.rejects(archive.saveAccountDetails(details({
    id: 'recurring', balance: eur(0), expectedBalance: 0, expectedCurrency: 'EUR',
  })), /Account currency changed/);
  await changeToYen('empty');
  const saved = await archive.snapshot();
  assert.deepEqual(new Map(saved.accounts.map(account => [account.id, account.currency])),
    new Map([['recurring', 'USD'], ['valuation', 'EUR'], ['maturity', 'EUR'], ['empty', 'JPY']]));
  assert.equal(saved.recurrences[0].amount_minor, 1299);
  assert.equal(saved.valuations[0].value_minor, 1299);
  assert.equal(saved.accounts.find(account => account.id === 'maturity').maturityMinor, 1299);
});

test('valuations and maturity are saved, read back and removed (I2)', async t => {
  const { archive } = await ledgerWithInvestment(t);
  await archive.saveValuation('titoli', '2026-11-01', eur(438000));
  await archive.saveValuation('titoli', '2026-12-01', eur(461200));
  await archive.saveValuation('titoli', '2026-12-01', eur(462000)); // same day: replaced
  await archive.saveAccountMaturity('titoli', '2029-12-31', eur(229000));
  let snapshot = await archive.snapshot();
  assert.deepEqual(snapshot.valuations.map(row => [row.date, row.value_minor]), [['2026-11-01', 438000], ['2026-12-01', 462000]]);
  const account = snapshot.accounts.find(item => item.id === 'titoli');
  assert.equal(account.maturesOn, '2029-12-31');
  assert.equal(account.maturityMinor, 229000);
  await archive.deleteValuation('titoli', '2026-11-01');
  snapshot = await archive.snapshot();
  assert.equal(snapshot.valuations.length, 1);
});

test('valuations and maturity are refused on accounts that are not investments, in the wrong currency or with bad numbers', async t => {
  const { archive } = await ledgerWithInvestment(t);
  await assert.rejects(() => archive.saveValuation('banca', '2026-12-01', eur(100)), /Not an investment account/);
  await assert.rejects(() => archive.saveValuation('titoli', '2026-12-01', moneyFromMinorUnits(100, 'USD')), /currency/);
  await assert.rejects(() => archive.saveValuation('titoli', '2026-12-01', eur(-1)), /Invalid/);
  await assert.rejects(() => archive.saveValuation('titoli', '2026-13-01', eur(1)), /date/i);
  await assert.rejects(() => archive.saveAccountMaturity('titoli', '2029-02-30', eur(1)), /date/i);
  await assert.rejects(() => archive.saveAccountMaturity('titoli', '2029-02-01', eur(-5)), /Invalid/);
});

test('valuations and maturity survive backup, restore and a second restore (version 20)', async t => {
  const { archive } = await ledgerWithInvestment(t);
  await archive.saveValuation('titoli', '2026-12-01', eur(462000));
  await archive.saveAccountMaturity('titoli', '2029-12-31', eur(229000));
  const backup = await archive.exportBackup();
  assert.equal(JSON.parse(backup).version, 20);
  const other = await openLedger(t);
  await other.archive.restoreBackup(backup);
  const snapshot = await other.archive.snapshot();
  assert.equal(snapshot.valuations[0].value_minor, 462000);
  assert.equal(snapshot.accounts.find(item => item.id === 'titoli').maturityMinor, 229000);
  assert.equal(await other.archive.exportBackup(), backup);
  assert.deepEqual(other.db.prepare('PRAGMA foreign_key_check').all(), []);
});

test('without valuations or maturities the backup keeps the older format, readable by older clients', async t => {
  const { archive } = await ledgerWithInvestment(t);
  const version = JSON.parse(await archive.exportBackup()).version;
  assert.ok(version < 20);
  const parsed = JSON.parse(await archive.exportBackup());
  assert.equal(parsed.tables.account_valuations, undefined);
  assert.equal(parsed.tables.accounts[0].matures_on, undefined);
});

test('a version 19 backup restores with no valuations and no maturities (I2)', async t => {
  const { archive } = await ledgerWithInvestment(t);
  await archive.saveValuation('titoli', '2026-12-01', eur(1)); // forces the complete (version 20) tables, then downgraded by hand
  const modern = JSON.parse(await archive.exportBackup());
  const tables = { ...modern.tables, accounts: modern.tables.accounts.map(({ matures_on, maturity_minor, ...row }) => row) };
  delete tables.account_valuations;
  const other = await openLedger(t);
  await other.archive.restoreBackup(JSON.stringify({ format: 'quadra-local-archive', version: 19, tables }));
  const snapshot = await other.archive.snapshot();
  assert.deepEqual(snapshot.valuations, []);
  const restored = snapshot.accounts.find(item => item.id === 'titoli');
  assert.equal(restored.kind, 'investment');
  assert.equal(restored.maturesOn, null);
  assert.equal(restored.maturityMinor, null);
});

test('a backup with a valuation for an unknown account or a negative value is rejected', () => {
  const base = { format: 'quadra-local-archive', version: 20 };
  const empty = Object.fromEntries(Object.keys(backupColumns).map(table => [table, []]));
  const account = { id: 'a', name: 'Conto', currency: 'EUR', type: 'asset', archived: 0, opened_on: null, kind: 'investment', include_in_total: 1,
    favorite: 0, sort_order: null, description: null, icon: null, color: null, matures_on: null, maturity_minor: null };
  const good = { account_id: 'a', date: '2026-12-01', value_minor: 5 };
  assert.doesNotThrow(() => parseBackup(JSON.stringify({ ...base, tables: { ...empty, accounts: [account], account_valuations: [good] } })));
  for (const bad of [{ ...good, account_id: 'zz' }, { ...good, value_minor: -1 }, { ...good, date: '2026-02-30' }]) {
    assert.throws(() => parseBackup(JSON.stringify({ ...base, tables: { ...empty, accounts: [account], account_valuations: [bad] } })), /invalid|calendar|format/i);
  }
  assert.throws(() => parseBackup(JSON.stringify({ ...base, tables: { ...empty, accounts: [{ ...account, matures_on: '2029-13-01' }] } })));
  assert.equal(typeof serializeBackup, 'function');
});

test('the value is the latest valuation plus deposits made after it, so a deposit is never a loss', async t => {
  const { archive } = await ledgerWithInvestment(t);
  await archive.saveValuation('titoli', '2026-11-01', eur(104000));
  // deposits: 1.000,00 on 2026-10-01, 500,00 on 2026-12-01 (after the valuation)
  const entries = [transferIn('t1', 'titoli', 100000, '2026-10-01'), transferIn('t2', 'titoli', 50000, '2026-12-01')];
  const movements = entries;
  const accounts = new Map([['banca', { id: 'banca', currency: 'EUR' }], ['titoli', { id: 'titoli', currency: 'EUR' }]]);
  const snapshot = await archive.snapshot();
  const account = snapshot.accounts.find(item => item.id === 'titoli');
  const summary = investmentSummary({ account, valuations: snapshot.valuations, movements, accounts, asOf: '2026-12-03' });
  assert.equal(summary.paid, 150000);
  assert.equal(summary.value, 104000 + 50000); // valued 1.040,00 on Nov 1, plus the 500,00 deposited since
  assert.equal(summary.valuedOn, '2026-11-01');
  assert.equal(summary.gain, 4000);
  assert.equal(summary.gainBasisPoints, 267); // 40,00 on 1.500,00 = 2,67 %
  const before = investmentSummary({ account, valuations: snapshot.valuations, movements, accounts, asOf: '2026-10-15' });
  assert.equal(before.value, 100000); // no valuation yet: counted at what was paid in
  assert.equal(before.valuedOn, null);
});

test('the example in the plan: 4.200 paid, valued 4.612 gives +412,00 and +9,8 %', () => {
  const paid = () => 420000;
  assert.deepEqual(investmentValue([{ date: '2026-12-01', value_minor: 461200 }], paid, '2026-12-03'), { value: 461200, valuedOn: '2026-12-01' });
  assert.equal(basisPoints(41200, 420000), 981);
  assert.equal(basisPoints(-41200, 420000), -981);
  assert.equal(basisPoints(5, 0), null);
});

test('a value can reach zero but never goes negative', () => {
  assert.equal(investmentValue([{ date: '2026-01-01', value_minor: 0 }], d => (d < '2026-02-01' ? 100000 : 0), '2026-03-01').value, 0);
});

test('time to maturity counts whole years and months', () => {
  assert.deepEqual(timeUntil('2026-12-03', '2029-12-03'), { past: false, years: 3, months: 0, totalMonths: 36 });
  assert.deepEqual(timeUntil('2026-12-03', '2027-12-02'), { past: false, years: 0, months: 11, totalMonths: 11 });
  assert.deepEqual(timeUntil('2026-12-03', '2028-03-31'), { past: false, years: 1, months: 3, totalMonths: 15 });
  assert.equal(timeUntil('2026-12-03', '2026-12-03').past, true);
  assert.equal(timeUntil('2026-12-03', '2026-01-01').past, true);
});

test('maturity is a reminder: it carries the expected gain but never changes paid or value', async t => {
  const { archive } = await ledgerWithInvestment(t);
  await archive.saveAccountMaturity('titoli', '2029-12-31', eur(229000));
  const snapshot = await archive.snapshot();
  const account = snapshot.accounts.find(item => item.id === 'titoli');
  const accounts = new Map([['titoli', { id: 'titoli', currency: 'EUR' }], ['banca', { id: 'banca', currency: 'EUR' }]]);
  const summary = investmentSummary({ account, valuations: [], movements: [transferIn('t1', 'titoli', 200000, '2026-10-03')], accounts, asOf: '2026-12-03' });
  assert.equal(summary.value, 200000);
  assert.equal(summary.maturity.amount, 229000);
  assert.equal(summary.maturity.gain, 29000);
  assert.equal(summary.maturity.remaining.years, 3);
});

import { mergeArchives } from '../src/features/sync/merge.ts';

test('sync merges valuations written on two devices on different days and flags the same day with different values', async t => {
  const { archive } = await ledgerWithInvestment(t);
  await archive.saveValuation('titoli', '2026-11-01', eur(100));
  const common = await archive.exportBackup();
  const withRow = (backup, date, value) => {
    const parsed = JSON.parse(backup);
    parsed.tables.account_valuations.push({ account_id: 'titoli', date, value_minor: value });
    return JSON.stringify(parsed);
  };
  const merged = JSON.parse(mergeArchives(common, withRow(common, '2026-12-01', 200), withRow(common, '2026-12-02', 300)));
  assert.deepEqual(merged.tables.account_valuations.map(row => row.date).sort(), ['2026-11-01', '2026-12-01', '2026-12-02']);
  assert.throws(() => mergeArchives(common, withRow(common, '2026-12-01', 200), withRow(common, '2026-12-01', 999)), /Concurrent archive changes/);
});

import { investmentValueSeries } from '../src/domain/ledger/investments.ts';
import { portfolioFigures } from '../src/features/accounts/portfolio.ts';
import { forecast30Days } from '../src/domain/ledger/forecast-30.ts';

test('the daily value series follows the latest valuation plus later deposits, and counts at what was paid before the first', () => {
  const points = [
    { date: '2026-10-31', value: 100000 }, { date: '2026-11-01', value: 100000 }, { date: '2026-11-02', value: 100000 },
    { date: '2026-12-01', value: 150000 },
  ];
  const series = investmentValueSeries([{ date: '2026-11-01', value_minor: 104000 }], points, date => (date === '2026-11-01' ? 100000 : 0));
  assert.deepEqual(series.map(point => point.value), [100000, 104000, 104000, 154000]);
});

test('portfolio figures sum converted value, paid and gain, and leave out accounts without a rate (I3)', () => {
  const accounts = [
    { id: 'eur', name: 'Titoli', currency: 'EUR', kind: 'investment', type: 'asset', archived: false },
    { id: 'usd', name: 'Dollari', currency: 'USD', kind: 'investment', type: 'asset', archived: false },
    { id: 'chf', name: 'Franchi', currency: 'CHF', kind: 'investment', type: 'asset', archived: false },
  ];
  const refs = new Map(accounts.map(account => [account.id, account]));
  const money = (id, minor) => ({ minorUnits: minor, currency: accounts.find(a => a.id === id).currency });
  const movements = [
    { id: 'o1', type: 'opening', accountId: 'eur', amount: money('eur', 420000), date: '2026-01-01' },
    { id: 'o2', type: 'opening', accountId: 'usd', amount: money('usd', 100000), date: '2026-01-01' },
    { id: 'o3', type: 'opening', accountId: 'chf', amount: money('chf', 5000), date: '2026-01-01' },
  ];
  const figures = portfolioFigures({
    accounts, valuations: [{ account_id: 'eur', date: '2026-12-01', value_minor: 461200 }], movements, accountRefs: refs, asOf: '2026-12-03',
    convert: (account, minor) => (account.currency === 'EUR' ? minor : account.currency === 'USD' ? Math.round(minor / 2) : null),
  });
  assert.equal(figures.paid, 420000 + 50000);
  assert.equal(figures.value, 461200 + 50000); // the dollar account has no valuation: counted at what was paid in
  assert.equal(figures.gain, 41200);
  assert.equal(figures.basisPoints, 877);
  assert.deepEqual(figures.missing.map(account => account.id), ['chf']);
  assert.equal(figures.perAccount.get('eur').gain, 41200);
  assert.equal(figures.perAccount.get('chf').value, 5000);
});

test('the 30-day forecast total leaves out investment accounts (I3)', () => {
  const accounts = [
    { id: 'banca', name: 'Conto', currency: 'EUR', kind: 'bank', type: 'asset', archived: false },
    { id: 'titoli', name: 'Titoli', currency: 'EUR', kind: 'investment', type: 'asset', archived: false },
  ];
  const movements = [
    { id: 'a', type: 'opening', accountId: 'banca', amount: { currency: 'EUR', minorUnits: 100000 }, date: '2026-12-01' },
    { id: 'b', type: 'opening', accountId: 'titoli', amount: { currency: 'EUR', minorUnits: 900000 }, date: '2026-12-01' },
  ];
  const result = forecast30Days({ from: '2026-12-03', accounts, movements, recurrences: [], exceptions: [] });
  assert.equal(result.base.referenceTotal.minorUnits, 100000n);
  assert.equal(Number(result.base.balances.get('titoli').minorUnits), 900000);
});

import { interestReceived } from '../src/domain/ledger/investments.ts';
import { parseInterestCategories, parsePreference } from '../src/domain/ledger/preferences.ts';

test('interest counts only received income in the chosen categories and year (I7)', () => {
  const movements = [
    { id: 'a', type: 'income', accountId: 'banca', amount: eur(120), categoryId: 'interessi', date: '2026-03-31' },
    { id: 'b', type: 'income', accountId: 'banca', amount: eur(80), categoryId: 'interessi', date: '2026-11-30' },
    { id: 'c', type: 'income', accountId: 'banca', amount: eur(5000), categoryId: 'stipendio', date: '2026-11-27' },
    { id: 'd', type: 'income', accountId: 'banca', amount: eur(70), categoryId: 'interessi', date: '2025-12-31' },
    { id: 'e', type: 'expense', accountId: 'banca', amount: eur(10), categoryId: 'interessi', date: '2026-05-01' },
    { id: 'f', type: 'income', accountId: 'banca', amount: eur(40), categoryId: 'interessi', date: '2026-12-31' },
    { id: 'g', type: 'income', accountId: 'usd', amount: moneyFromMinorUnits(100, 'USD'), categoryId: 'interessi', date: '2026-05-01' },
  ];
  const totals = interestReceived(movements, new Set(['interessi']), '2026-12-07');
  assert.deepEqual([...totals], [['EUR', 200n], ['USD', 100n]]);
  assert.equal(interestReceived(movements, new Set(), '2026-12-07').size, 0);
});

test('the interest categories preference is a comma list of ids and survives backup (I7)', async t => {
  assert.equal(parsePreference('interest_categories', 'a,b'), 'a,b');
  assert.throws(() => parsePreference('interest_categories', 'a,,b'));
  assert.throws(() => parsePreference('interest_categories', ''));
  assert.deepEqual([...parseInterestCategories('a,b')], ['a', 'b']);
  const { archive } = await openLedger(t);
  await archive.savePreference('interest_categories', 'x,y');
  const other = await openLedger(t);
  await other.archive.restoreBackup(await archive.exportBackup());
  assert.equal((await other.archive.snapshot()).preferences.interest_categories, 'x,y');
});

test('review: interest booked on the account is a return, not money paid in', () => {
  const accounts = new Map([['banca', { id: 'banca', currency: 'EUR' }], ['titoli', { id: 'titoli', currency: 'EUR' }]]);
  const movements = [
    transferIn('t1', 'titoli', 1000000, '2026-01-10'),
    { id: 'i1', type: 'income', accountId: 'titoli', amount: eur(20000), date: '2026-06-30', categoryId: 'interessi' },
    { id: 'f1', type: 'expense', accountId: 'titoli', amount: eur(500), date: '2026-07-01', categoryId: 'commissioni' },
  ];
  const summary = investmentSummary({ account: { id: 'titoli' }, valuations: [], movements, accounts, asOf: '2026-12-03' });
  assert.equal(summary.paid, 1000000);
  assert.equal(summary.value, 1019500);
  assert.equal(summary.gain, 19500);
});

test('review: a short month ending on its last day counts as a full month', () => {
  assert.equal(timeUntil('2026-01-31', '2026-02-28').totalMonths, 1);
  assert.equal(timeUntil('2027-02-28', '2028-02-29').totalMonths, 12);
  assert.equal(timeUntil('2026-01-31', '2026-02-27').totalMonths, 0);
});

test('review: changing an account to a card makes it a liability, and back again', async t => {
  const { archive } = await openLedger(t);
  await archive.saveAccountDetails(details({ id: 'c', kind: 'bank', balance: eur(0) }));
  await archive.saveAccountDetails(details({ id: 'c', kind: 'card', balance: eur(0), expectedBalance: 0 }));
  assert.equal((await archive.snapshot()).accounts.find(account => account.id === 'c').type, 'liability');
  await archive.saveAccountDetails(details({ id: 'c', kind: 'bank', balance: eur(0), expectedBalance: 0 }));
  assert.equal((await archive.snapshot()).accounts.find(account => account.id === 'c').type, 'asset');
});

import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';

import { parseAccountingDate } from '../src/domain/ledger/accounting-date.ts';
import { calendarOccurrences } from '../src/domain/ledger/forecast.ts';
import { calculateExpenseTotals } from '../src/domain/ledger/ledger.ts';
import { moneyFromMinorUnits, parseMoney } from '../src/domain/ledger/money.ts';
import { flowTotals } from '../src/features/insights/summary.ts';
import { budgetStatus, budgetsForMonth, cashFlow, referenceTotal, savingsProgress, totalsByCurrency } from '../src/domain/ledger/planning.ts';
import { ownShareMovements, shareProgress } from '../src/domain/ledger/reimbursements.ts';
import { parseEcbRates, parseFrankfurterRates } from '../src/features/local-ledger/ecb-rate.ts';
import { decryptBackup, encryptBackup } from '../src/features/local-ledger/encrypted-backup.ts';
import { exportLedgerCsv } from '../src/features/local-ledger/export-csv.ts';
import { merchantKey } from '../src/domain/ledger/merchant-rule.ts';
import { receiveWalletDrafts, walletDraftIntent } from '../src/features/local-ledger/wallet-intake.ts';
import { demoCsv } from '../src/features/demo/data.mjs';
import { migrations } from '../src/features/local-ledger/schema.ts';
import { LedgerArchive } from '../src/features/local-ledger/archive.ts';
import { mergeArchives } from '../src/features/sync/merge.ts';

const csv = await readFile(new URL('../../project-docs/personal-finance-manager/fixtures/1money-sample-it.csv', import.meta.url), 'utf8');
const [header, first] = csv.trimEnd().split('\n');

function importFile(text = csv, name = 'fixture.csv') {
  return { id: createHash('sha256').update(text).digest('hex'), name, text };
}

function open(filename = ':memory:') {
  const db = new DatabaseSync(filename);
  const archive = new LedgerArchive({
    async execAsync(sql) { db.exec(sql); },
    async getAllAsync(sql, ...params) { return db.prepare(sql).all(...params); },
    async runAsync(sql, ...params) { return db.prepare(sql).run(...params); },
  }, randomUUID);
  return { db, archive };
}

test('migrates an empty database, saves the fixture and reopens it with all seven balances', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'quadra-sqlite-'));
  try {
    const filename = join(directory, 'ledger.db');
    let { db, archive } = open(filename);
    await archive.initialize();
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, migrations.length);
    const file = importFile();
    assert.deepEqual(await archive.confirmImport(file), { written: 12, skipped: 0, invalid: 0, review: 0 });
    db.close();

    ({ db, archive } = open(filename));
    await archive.initialize();
    const stored = await archive.snapshot();
    assert.equal(stored.entries.length, 12);
    assert.equal(stored.batches.length, 1);
    assert.equal(stored.categories.length, 9);
    assert.equal(stored.entries.find(entry => entry.movement.note === 'Pagamento in valuta estera').tag, 'viaggio');
    assert.deepEqual(Object.fromEntries(stored.accounts.map(account => [
      account.name, stored.balances.get(account.id).minorUnits,
    ])), {
      'Conto Corrente': 194849, 'Carta Credito': -10830, Risparmi: -20000,
      Contanti: -220, 'Revolut EUR': -10000, 'Revolut USD': 8351, 'Conto Deposito': 50000,
    });
    assert.deepEqual(await archive.confirmImport(file), { written: 0, skipped: 12, invalid: 0, review: 0 });
    db.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('tracks personal loans in both directions without treating settlements as income or expenses', async () => {
  const { db, archive } = open();
  const copy = open();
  try {
    await archive.initialize();
    await copy.archive.initialize();
    await archive.saveAccount({ id: 'cash-jpy', name: 'Cash', currency: 'JPY', type: 'asset' });
    await archive.saveAccount({ id: 'cash-kwd', name: 'Cash KWD', currency: 'KWD', type: 'asset' });
    const baseline = await archive.exportBackup();
    await copy.archive.restoreBackup(baseline);
    await copy.archive.renameAccount('cash-jpy', 'Cash', 'Cash JPY');
    const date = parseAccountingDate('2026-07-14');
    const borrowing = { id: 'borrowed', type: 'liability', person: 'Persona prova', name: 'Prestito ricevuto',
      date, amount: parseMoney('800', 'JPY'), cashAccountId: 'cash-jpy' };
    await Promise.all([archive.openPersonalLoan(borrowing), archive.openPersonalLoan(borrowing)]);
    await archive.openPersonalLoan({ ...borrowing, id: 'lent', type: 'asset', name: 'Prestito concesso', amount: parseMoney('300', 'JPY') });
    const payment = { id: 'repayment', loanId: 'borrowed', cashAccountId: 'cash-jpy', date, amount: parseMoney('250', 'JPY') };
    await archive.recordLoanSettlement(payment);
    await archive.recordLoanSettlement(payment);
    await archive.recordLoanSettlement({ ...payment, id: 'collection', loanId: 'lent', cashAccountId: 'cash-kwd', amount: parseMoney('100', 'JPY'), cashAmount: parseMoney('0.195', 'KWD') });
    await assert.rejects(archive.recordLoanSettlement({ ...payment, id: 'too-much', amount: parseMoney('551', 'JPY') }), /exceeds/);
    const merged = mergeArchives(baseline, await archive.exportBackup(), await copy.archive.exportBackup());
    await copy.archive.restoreBackup(merged);
    const snapshot = await copy.archive.snapshot();
    assert.equal(snapshot.personalLoans.length, 2);
    assert.equal(snapshot.accounts.find(account => account.id === 'cash-jpy').name, 'Cash JPY');
    assert.equal(snapshot.reimbursements.people.length, 1);
    assert.equal(snapshot.balances.get('borrowed').minorUnits, -550);
    assert.equal(snapshot.balances.get('lent').minorUnits, 200);
    assert.equal(snapshot.balances.get('cash-jpy').minorUnits, 250);
    assert.equal(snapshot.balances.get('cash-kwd').minorUnits, 195);
    assert.equal(snapshot.entries.length, 4);
    await assert.rejects(copy.archive.deleteMovement('lent', 0, (await copy.archive.snapshot()).generation), /opens a personal loan/);
    const invalid = JSON.parse(await archive.exportBackup());
    invalid.tables.movements = invalid.tables.movements.filter(row => row.id !== 'lent');
    await assert.rejects(copy.archive.restoreBackup(JSON.stringify(invalid)), /invalid data/);
    assert.deepEqual(cashFlow(snapshot.entries.map(row => row.movement), '2026-07'), []);
    const legacy = JSON.parse(await archive.exportBackup());
    legacy.version = 8;
    delete legacy.tables.personal_loans;
    await copy.archive.restoreBackup(JSON.stringify(legacy));
    assert.deepEqual((await copy.archive.snapshot()).personalLoans, []);
  } finally {
    copy.db.close();
    db.close();
  }
});

test('maps fresh ECB rates to exact units for currencies with different precision', async () => {
  const { archive, db } = open();
  try {
    db.exec(migrations.slice(0, 10).join('\n'));
    db.exec("PRAGMA user_version = 10; INSERT INTO reference_rates VALUES ('2026-06-26', '1.2');");
    await archive.initialize();
    assert.deepEqual((await archive.planning()).quotes, [
      { date: '2026-06-26', currency: 'USD', unitsPerEuro: '1.2', source: 'ecb' },
    ]);
    const rate = parseEcbRates('CURRENCY,TIME_PERIOD,OBS_VALUE\nJPY,2026-06-29,160\nUSD,2026-06-26,1.2\nCHF,2026-06-29,0.9\nKWD,2026-06-29,0.35');
    const supplementary = parseFrankfurterRates([{ date: '2026-06-29', base: 'EUR', quote: 'CHF', rate: 0.899 }]);
    await archive.cacheReferenceQuotes(rate);
    await archive.cacheReferenceQuotes(supplementary);
    const cached = (await archive.planning()).quotes;
    assert.equal(cached.find(row => row.currency === 'CHF').source, 'ecb');
    assert.equal(cached.find(row => row.currency === 'USD').date, '2026-06-26');
    const amounts = [parseMoney('160', 'JPY'), parseMoney('0.350', 'KWD'), parseMoney('-0.45', 'CHF')];
    assert.deepEqual(referenceTotal(amounts, rate), { currency: 'EUR', minorUnits: 150n });
    assert.deepEqual(referenceTotal(amounts, rate, 'JPY'), { currency: 'JPY', minorUnits: 240n });
    assert.deepEqual(referenceTotal(amounts, rate, 'KWD'), { currency: 'KWD', minorUnits: 525n });
    assert.equal(referenceTotal([...amounts, parseMoney('1', 'USD')], rate), null);
  } finally {
    db.close();
  }
});

test('renaming an account preserves its balance, movements and stable ID across backup', async () => {
  const { db, archive } = open();
  const restored = open();
  try {
    await archive.initialize();
    await restored.archive.initialize();
    await archive.confirmImport(importFile());
    const before = await archive.snapshot();
    const account = before.accounts.find(row => row.name === 'Revolut USD');
    await archive.renameAccount(account.id, account.name, '  Conto viaggi  ');
    await archive.renameAccount(account.id, account.name, 'Conto viaggi');
    await assert.rejects(archive.renameAccount(account.id, account.name, 'Nome concorrente'), /Account changed/);
    await assert.rejects(archive.renameAccount(account.id, 'Conto viaggi', '  '), /requires a name/);
    await restored.archive.restoreBackup(await archive.exportBackup());
    const after = await restored.archive.snapshot();
    assert.deepEqual(after.accounts.find(row => row.id === account.id), { ...account, name: 'Conto viaggi' });
    assert.deepEqual(after.entries, before.entries);
    assert.deepEqual(after.balances, before.balances);
    assert.deepEqual(await restored.archive.confirmImport(importFile()), { written: 0, skipped: 12, invalid: 0, review: 0 });
  } finally {
    restored.db.close();
    db.close();
  }
});

test('serializes concurrent confirmation and distinguishes legitimate identical purchases from overlapping files', async () => {
  const { db, archive } = open();
  await archive.initialize();
  const double = importFile([header, first, first].join('\n'));
  const overlapping = importFile([header, first].join('\n'));

  const results = await Promise.all([archive.confirmImport(double), archive.confirmImport(double)]);
  assert.deepEqual(results.map(result => result.written), [2, 0]);
  assert.equal((await archive.prepareImport(overlapping)).candidates[0].line, 2);
  assert.equal((await archive.confirmImport(overlapping)).review, 1);
  assert.equal((await archive.confirmImport(overlapping, [2])).written, 1);
  assert.equal((await archive.confirmImport(overlapping, [2])).skipped, 1);
  assert.equal((await archive.snapshot()).entries.length, 3);
  db.close();
});

test('rolls back the whole batch if the second insertion fails, then accepts a retry', async () => {
  const { db, archive } = open();
  await archive.initialize();
  const initial = importFile([header, first].join('\n'));
  await archive.confirmImport(initial);
  const before = await archive.snapshot();
  db.exec(`CREATE TEMP TRIGGER fail_after_first BEFORE INSERT ON movements
    WHEN (SELECT count(*) FROM movements) = 2 BEGIN SELECT RAISE(ABORT, 'synthetic failure'); END;`);
  await assert.rejects(archive.confirmImport(importFile(), [2]), /synthetic failure/);
  assert.deepEqual(await archive.snapshot(), before);
  assert.equal(db.prepare('SELECT count(*) AS n FROM import_rows').get().n, 1);
  db.exec('DROP TRIGGER fail_after_first');
  assert.equal((await archive.confirmImport(importFile())).written, 11);
  db.close();
});

test('undo previews both transfer legs, protects edits and links, rejects stale confirmation and restores only removed rows', async () => {
  const { db, archive } = open();
  await archive.initialize();
  const file = importFile();
  await archive.confirmImport(file);
  const original = await archive.prepareUndo(file.id);
  const ids = db.prepare('SELECT movement_id AS id FROM import_rows ORDER BY line LIMIT 2').all();
  db.prepare('UPDATE movements SET tag = ? WHERE id = ?').run('tag sintetico modificato', ids[0].id);
  db.prepare('INSERT INTO movement_links VALUES (?, ?)').run(ids[1].id, 'linked-synthetic');
  await assert.rejects(archive.undo(original), /changed/);
  const proposed = await archive.prepareUndo(file.id);
  assert.equal(proposed.removable, 10);
  assert.equal(proposed.protected, 2);
  assert.deepEqual(proposed.protectedRows, [
    { line: 2, edited: true, linked: false },
    { line: 3, edited: false, linked: true },
  ]);
  assert.equal(proposed.changes.find(change => change.account.name === 'Revolut USD').amount.minorUnits, -8351);
  assert.equal(await archive.undo(proposed), 10);
  assert.equal((await archive.snapshot()).entries.length, 2);
  assert.deepEqual(await archive.confirmImport(file), { written: 10, skipped: 2, invalid: 0, review: 0 });
  assert.equal((await archive.snapshot()).entries.length, 12);
  assert.equal(db.prepare('SELECT tag FROM movements WHERE id = ?').get(ids[0].id).tag, 'tag sintetico modificato');
  db.close();
});

test('refuses a database schema newer than it supports', async () => {
  const { db, archive } = open();
  db.exec('PRAGMA user_version = 99');
  await assert.rejects(archive.initialize(), /Unsupported/);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 99);
  db.close();
});

test('upgrades a version 1 archive while keeping its accounts', async () => {
  const { db, archive } = open();
  db.exec(migrations[0]);
  db.exec('PRAGMA user_version = 1');
  db.prepare('INSERT INTO accounts (id, name, currency, type) VALUES (?, ?, ?, ?)').run('test', 'Conto demo', 'EUR', 'asset');
  await archive.initialize();
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, migrations.length);
  assert.equal((await archive.snapshot()).balances.get('test').minorUnits, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM reconciliations').get().n, 0);
  db.close();
});

test('persists an opening and a reviewed adjustment without changing spending totals', async () => {
  const { db, archive } = open();
  await archive.initialize();
  await archive.confirmImport(importFile());
  const account = (await archive.snapshot()).accounts.find(account => account.name === 'Conto Corrente');
  const from = parseAccountingDate('2026-07-01');
  const through = parseAccountingDate('2026-07-11');
  const original = await archive.snapshot();
  const staleAdjustment = await archive.prepareBalanceCheck(account.id, through, parseMoney('2100', 'EUR'), 'adjustment');
  const opening = await archive.prepareBalanceCheck(account.id, from, parseMoney('100', 'EUR'), 'opening');
  await archive.confirmBalanceCheck(opening);
  await archive.confirmBalanceCheck(opening);
  await assert.rejects(archive.confirmBalanceCheck(staleAdjustment), /changed/);
  const adjustment = await archive.prepareBalanceCheck(account.id, through, parseMoney('2100', 'EUR'), 'adjustment');
  assert.equal(adjustment.book.minorUnits, 204849);
  assert.equal(adjustment.difference.minorUnits, 5151);
  await archive.confirmBalanceCheck(adjustment);
  const stored = await archive.snapshot();
  assert.equal(stored.balances.get(account.id).minorUnits, 210000);
  assert.deepEqual(
    calculateExpenseTotals(stored.entries.map(entry => entry.movement), { from, through }),
    calculateExpenseTotals(original.entries.map(entry => entry.movement), { from, through }),
  );
  assert.equal(db.prepare('SELECT count(*) AS n FROM reconciliations').get().n, 2);
  db.close();
});

test('restores an archive atomically, keeps previous data and refuses a malformed movement', async () => {
  const original = open();
  const destination = open();
  const empty = open();
  await original.archive.initialize();
  await destination.archive.initialize();
  await original.archive.confirmImport(importFile());
  await destination.archive.confirmImport(importFile([header, first].join('\n')));
  const before = await destination.archive.exportBackup();
  const backup = await original.archive.exportBackup();
  await empty.archive.initialize();
  await empty.archive.restoreBackup(backup);
  assert.equal(await empty.archive.exportBackup(), backup);
  assert.equal((await empty.archive.snapshot()).accounts.length, 7);
  empty.db.close();
  const broken = JSON.parse(backup);
  broken.tables.movements[0].payload = JSON.stringify({ id: 'broken', type: 'transfer' });
  await assert.rejects(destination.archive.restoreBackup(JSON.stringify(broken)));
  assert.equal(await destination.archive.exportBackup(), before);
  assert.equal(await destination.archive.previousBackup(), null);

  destination.db.exec(`CREATE TEMP TRIGGER fail_restore BEFORE INSERT ON movements
    WHEN (SELECT count(*) FROM movements) = 2 BEGIN SELECT RAISE(ABORT, 'synthetic restore failure'); END;`);
  await assert.rejects(destination.archive.restoreBackup(backup), /synthetic restore failure/);
  assert.equal(await destination.archive.exportBackup(), before);
  assert.equal(await destination.archive.previousBackup(), null);
  destination.db.exec('DROP TRIGGER fail_restore');

  await destination.archive.restoreBackup(backup);
  assert.equal(await destination.archive.exportBackup(), backup);
  assert.equal(await destination.archive.previousBackup(), before);
  assert.equal((await destination.archive.snapshot()).entries.length, 12);
  assert.equal((await destination.archive.confirmImport(importFile())).written, 0);
  await destination.archive.restoreBackup(await destination.archive.previousBackup());
  assert.equal((await destination.archive.snapshot()).entries.length, 1);
  original.db.close();
  destination.db.close();
});

const sampleDate = parseAccountingDate('2026-07-11');

async function addTestAccounts(archive) {
  await archive.saveAccount({ id: 'cash', name: 'Conto demo', type: 'asset', currency: 'EUR' });
  await archive.saveAccount({ id: 'savings', name: 'Risparmi demo', type: 'asset', currency: 'USD' });
}

function sampleExpense(id, money = '25') {
  return {
    id, type: 'expense', date: sampleDate, accountId: 'cash', amount: parseMoney(money, 'EUR'),
    note: 'nota sintetica',
  };
}

function sampleTransfer() {
  return {
    id: 'transfer-demo', type: 'transfer', date: sampleDate,
    fromAccountId: 'cash', toAccountId: 'savings', fromAmount: parseMoney('10', 'EUR'), toAmount: parseMoney('12', 'USD'),
  };
}

test('manual saves, revision checks, duplicate and deletion keep both transfer legs exact', async () => {
  const { archive, db } = open();
  await archive.initialize();
  await addTestAccounts(archive);
  const initial = sampleExpense('demo');
  await Promise.all([
    archive.saveMovement(initial, 'tag demo', 'Alimentari'),
    archive.saveMovement(initial, 'tag demo', 'Alimentari'),
  ]);
  await archive.saveMovement(sampleExpense('demo', '26'), 'tag demo', 'Alimentari', 0);
  await assert.rejects(archive.saveMovement(sampleExpense('demo', '27'), 'tag demo', 'Alimentari', 0), /changed/);
  await archive.saveMovement(sampleExpense('copy', '26'), 'tag demo', 'Alimentari');
  await archive.saveMovement(sampleTransfer(), '', '');
  await archive.deleteMovement('demo', 1);
  await archive.deleteMovement('demo', 1);
  const { balances, entries } = await archive.snapshot();
  assert.equal(balances.get('cash').minorUnits, -3600);
  assert.equal(balances.get('savings').minorUnits, 1200);
  assert.equal(entries.length, 2);
  db.close();
});

test('bulk metadata edits roll back on stale rows and preserve balances when retried', async () => {
  const { archive, db } = open();
  await archive.initialize();
  await addTestAccounts(archive);
  await archive.saveMovement(sampleExpense('first'), 'vecchio tag', 'Alimentari');
  await archive.saveMovement(sampleExpense('second'), 'vecchio tag', 'Alimentari');
  await archive.saveMovement(sampleExpense('second', '26'), 'vecchio tag', 'Alimentari', 0);

  const stale = [{ id: 'first', revision: 0 }, { id: 'second', revision: 0 }];
  await assert.rejects(archive.updateMovementMetadata(stale, { tag: 'nuovo tag' }), /selected movement changed/);
  const readTags = db.prepare('SELECT tag, revision FROM movements ORDER BY id');
  assert.deepEqual(readTags.all().map(row => [row.tag, row.revision]), [['vecchio tag', 0], ['vecchio tag', 1]]);

  await archive.updateMovementMetadata([stale[0], { id: 'second', revision: 1 }], { tag: 'nuovo tag' });
  assert.deepEqual(readTags.all().map(row => [row.tag, row.revision]), [['nuovo tag', 1], ['nuovo tag', 2]]);
  assert.equal((await archive.snapshot()).balances.get('cash').minorUnits, -5100);
  db.close();
});

test('budgets, savings allocations and reference currency are separate from recorded transfers', async () => {
  const { archive, db } = open();
  await archive.initialize();
  await addTestAccounts(archive);
  await archive.saveMovement(sampleExpense('demo'), '', 'Alimentari');
  await archive.saveMovement(sampleTransfer(), '', '');
  await archive.saveBudget('2026-07', parseMoney('100', 'EUR'), null);
  await archive.saveSavingsGoal('goal', 'Traguardo demo', 'savings', parseMoney('30', 'USD'));
  await archive.saveSavingsGoal('another-goal', 'Secondo obiettivo', 'savings', parseMoney('40', 'USD'));
  await archive.setSavingsAllocation('goal', 'transfer-demo', true);
  await archive.setSavingsAllocation('goal', 'transfer-demo', true);
  await assert.rejects(archive.setSavingsAllocation('another-goal', 'transfer-demo', true), /already allocated/);
  const { accounts, balances, entries } = await archive.snapshot();
  const movements = entries.map(entry => entry.movement);
  const planning = await archive.planning();
  assert.equal(budgetStatus(planning.budgets[0], cashFlow(movements, '2026-07')).remaining.minorUnits, 7500n);
  assert.equal(savingsProgress(planning.goals.find(goal => goal.id === 'goal'), planning.allocations,
    new Map(movements.map(movement => [movement.id, movement])), 'USD').minorUnits, 1200);
  const currencyBalances = totalsByCurrency(accounts, balances);
  assert.equal(referenceTotal(currencyBalances), null);
  const rate = parseEcbRates("CURRENCY,TIME_PERIOD,OBS_VALUE\nUSD,2026-07-11,1.2");
  await archive.cacheReferenceQuotes(rate);
  assert.deepEqual((await archive.planning()).quotes, rate);
  assert.equal(referenceTotal(currencyBalances, rate).minorUnits, -2500n);
  assert.equal((await archive.snapshot()).entries.length, 2);
  const archiveCopy = open();
  await archiveCopy.archive.initialize();
  await archiveCopy.archive.restoreBackup(await archive.exportBackup());
  const copied = await archiveCopy.archive.planning();
  assert.deepEqual(copied.budgets, planning.budgets);
  assert.deepEqual(copied.allocations, planning.allocations);
  assert.deepEqual(copied.goals, planning.goals);
  await archive.deleteMovement('transfer-demo', 0);
  assert.deepEqual((await archive.planning()).allocations, []);
  assert.equal((await archive.snapshot()).entries.some(entry => entry.movement.id === 'transfer-demo'), false);
  archiveCopy.db.close();
  db.close();
});

test('a version 1 backup still restores and its ledger can be exported to a spreadsheet', async () => {
  const { archive, db } = open();
  await archive.initialize();
  await addTestAccounts(archive);
  await archive.saveMovement({ ...sampleExpense('demo'), note: '=A1,"prova"\nseconda riga' }, '@tag', 'Alimentari');
  await archive.saveMovement(sampleTransfer(), '', '');
  const version1 = JSON.parse(await archive.exportBackup());
  version1.version = 1;
  for (const key of ['budgets', 'savings_goals', 'savings_allocations']) delete version1.tables[key];
  await archive.restoreBackup(JSON.stringify(version1));
  const { accounts, categories, entries } = await archive.snapshot();
  const csv = exportLedgerCsv(accounts, categories, entries);
  assert.match(csv, /"Trasferimento","Conto demo","Risparmi demo","","10\.00","EUR","12\.00","USD"/);
  assert.match(csv, /"'@tag","'=A1,""prova""\nseconda riga"/);
  db.close();
});

test('portable backup authenticates data and restores it with the right password only', async () => {
  const original = open();
  const replacement = open();
  const password = 'Password sintetica ✓';
  await original.archive.initialize();
  await replacement.archive.initialize();
  await original.archive.confirmImport(importFile());
  const encrypted = await encryptBackup(await original.archive.exportBackup(), password, randomBytes(28));
  assert.ok(!encrypted.includes('Conto Corrente'));
  await assert.rejects(decryptBackup(encrypted, 'Password errata demo'));
  const corrupt = JSON.parse(encrypted);
  corrupt.data = (corrupt.data[0] === 'e' ? 'f' : 'e') + corrupt.data.slice(1);
  await assert.rejects(decryptBackup(JSON.stringify(corrupt), password));
  assert.equal((await replacement.archive.snapshot()).entries.length, 0);
  await replacement.archive.restoreBackup(await decryptBackup(encrypted, password));
  assert.equal((await replacement.archive.snapshot()).entries.length, 12);
  original.db.close();
  replacement.db.close();
});

test('one expense supports several people, partial repayments and different receiving accounts', async () => {
  const { archive, db } = open();
  await archive.initialize();
  await archive.saveAccount({ id: 'card', name: 'Carta demo', type: 'liability', currency: 'EUR' });
  await archive.saveAccount({ id: 'bank', name: 'Conto demo', type: 'asset', currency: 'EUR' });
  await archive.saveAccount({ id: 'cash', name: 'Contanti demo', type: 'asset', currency: 'EUR' });
  await archive.saveMovement({ ...sampleExpense('expense', '60'), accountId: 'card' }, '', 'Salute');
  await archive.savePerson({ id: 'one', name: 'Persona demo' });
  await archive.savePerson({ id: 'two', name: 'Seconda persona demo' });
  await archive.saveReimbursementShare('expense', 'one', parseMoney('40', 'EUR'));
  await archive.saveReimbursementShare('expense', 'two', parseMoney('10', 'EUR'));
  await assert.rejects(archive.saveReimbursementShare('expense', 'two', parseMoney('21', 'EUR')), /shares exceed/);
  const firstShare = JSON.stringify(['expense', 'one']);
  const payment = {
    payment: { id: 'first-paid', amount: parseMoney('25', 'EUR'), accountId: 'bank', date: sampleDate, note: 'Rimborso demo' },
    portions: [{ shareId: firstShare, minorUnits: 2500 }],
  };
  await Promise.all([archive.recordReimbursement(payment), archive.recordReimbursement(payment)]);
  let stored = await archive.snapshot();
  assert.equal(stored.balances.get('card').minorUnits, -6000);
  assert.equal(stored.balances.get('bank').minorUnits, 2500);
  assert.equal(shareProgress(stored.reimbursements).find(share => share.id === firstShare).remaining, 1500);
  await archive.recordReimbursement({
    payment: { id: 'cash-paid', amount: parseMoney('5', 'EUR'), accountId: 'cash', date: sampleDate, note: 'Contanti demo' },
    portions: [{ shareId: firstShare, minorUnits: 500 }],
  });
  stored = await archive.snapshot();
  assert.equal(stored.balances.get('cash').minorUnits, 500);
  const moves = stored.entries.map(entry => entry.movement);
  const gross = cashFlow(moves, '2026-07');
  const personal = cashFlow(ownShareMovements(moves, stored.reimbursements), '2026-07');
  assert.equal(gross.find(row => row.kind === 'expense' && row.categoryId === null).amount.minorUnits, 6000n);
  assert.equal(personal.find(row => row.kind === 'expense' && row.categoryId === null).amount.minorUnits, 1000n);
  assert.equal(personal.some(row => row.kind === 'income'), false);
  await assert.rejects(archive.saveMovement({ ...sampleExpense('expense', '49'), accountId: 'card' }, '', 'Salute', 0), /shares exceed/);
  await assert.rejects(archive.removeReimbursementShare(firstShare), /constraint/i);
  db.close();
});

test('linking one incoming payment to two expenses never creates a second credit and survives backup', async () => {
  const { archive, db } = open();
  await archive.initialize();
  await addTestAccounts(archive);
  await archive.saveMovement(sampleExpense('first'), '', '');
  await archive.saveMovement(sampleExpense('second'), '', '');
  await archive.saveMovement({
    id: 'existing', type: 'income', date: sampleDate, accountId: 'cash', amount: parseMoney('32', 'EUR'),
  }, '', '');
  await archive.savePerson({ id: 'person', name: 'Persona demo' });
  for (const id of ['first', 'second']) await archive.saveReimbursementShare(id, 'person', parseMoney('20', 'EUR'));
  const shares = (await archive.snapshot()).reimbursements.shares;
  await archive.recordReimbursement({
    payment: { id: 'existing' }, portions: shares.map(share => ({ shareId: share.id, minorUnits: 1500 })),
  });
  const snapshot = await archive.snapshot();
  assert.equal(snapshot.balances.get('cash').minorUnits, -1800);
  assert.equal(snapshot.entries.length, 3);
  assert.deepEqual(shareProgress(snapshot.reimbursements).map(share => share.remaining), [500, 500]);
  assert.equal(ownShareMovements(snapshot.entries.map(row => row.movement), snapshot.reimbursements)
    .find(move => move.type === 'income').amount.minorUnits, 200);
  const replacement = open();
  await replacement.archive.initialize();
  await replacement.archive.restoreBackup(await archive.exportBackup());
  assert.deepEqual((await replacement.archive.snapshot()).reimbursements, snapshot.reimbursements);
  replacement.db.close();
  db.close();
});

test('payment drafts leave balances unchanged until first confirmation and ignore repeated captures', async () => {
  const { archive, db } = open();
  await archive.initialize();
  await addTestAccounts(archive);
  const original = { date: sampleDate, amount: parseMoney('8.40', 'EUR'), accountId: null, merchant: 'Esercente demo', category: '', note: '' };
  const capture = { source: 'wallet', externalId: 'synthetic-event', details: original };
  const [id, repeated] = await Promise.all([archive.captureDraft(capture), archive.captureDraft(capture)]);
  assert.equal(id, repeated);
  assert.equal((await archive.snapshot()).balances.get('cash').minorUnits, 0);
  await assert.rejects(archive.resolveDraft(id, original), /date, amount and account/);
  const reviewed = { ...original, accountId: 'cash', category: 'Alimentari', tag: 'famiglia' };
  await archive.saveDraft(id, reviewed);
  const [posted, duplicate] = await Promise.all([archive.resolveDraft(id, reviewed), archive.resolveDraft(id, reviewed)]);
  assert.equal(posted, duplicate);
  assert.equal((await archive.snapshot()).entries.find(entry => entry.movement.id === posted).tag, 'famiglia');
  assert.equal((await archive.snapshot()).balances.get('cash').minorUnits, -840);
  assert.equal((await archive.listDrafts())[0].original.accountId, null);
  assert.equal((await archive.listDrafts())[0].details.accountId, 'cash');
  db.close();
});

test('matching a draft to an already imported CSV expense preserves a single expense', async () => {
  const { archive, db } = open();
  await archive.initialize();
  const file = importFile();
  await archive.confirmImport(file);
  const snapshot = await archive.snapshot();
  const existing = snapshot.entries.find(({ movement }) => movement.note === 'Ordine online, include una virgola nella nota').movement;
  const details = { date: existing.date, amount: existing.amount, accountId: null, merchant: 'Esercente demo', category: '', note: '' };
  const first = await archive.captureDraft({ source: 'wallet', externalId: 'draft-one', details });
  const second = await archive.captureDraft({ source: 'wallet', externalId: 'draft-two', details });
  await assert.rejects(archive.resolveDraft(first, { ...details, amount: parseMoney('1', 'EUR') }, existing.id), /does not match/);
  await archive.resolveDraft(first, details, existing.id);
  await assert.rejects(archive.resolveDraft(second, details, existing.id), /unique/i);
  await archive.discardDraft(second);
  assert.equal((await archive.snapshot()).entries.length, 12);
  assert.equal((await archive.prepareUndo(file.id)).protected, 1);
  const restored = open();
  await restored.archive.initialize();
  await restored.archive.restoreBackup(await archive.exportBackup());
  assert.deepEqual(await restored.archive.listDrafts(), await archive.listDrafts());
  restored.db.close();
  db.close();
});

test('every promised share lowers the out-of-pocket amount whatever its legacy treatment, even on the same expense', async () => {
  const { archive, db } = open();
  await archive.initialize();
  await addTestAccounts(archive);
  await archive.saveMovement(sampleExpense('mixed', '60'), '', 'Salute');
  await archive.savePerson({ id: 'supporter', name: 'Persona di prova A' });
  await archive.savePerson({ id: 'friend', name: 'Persona di prova B' });
  await archive.saveReimbursementShare('mixed', 'supporter', parseMoney('40', 'EUR'), 'personal');
  await archive.saveReimbursementShare('mixed', 'friend', parseMoney('10', 'EUR'), 'shared');
  const first = await archive.snapshot();
  const report = ({ entries, reimbursements }) => cashFlow(
    ownShareMovements(entries.map(entry => entry.movement), reimbursements), '2026-07',
  );
  assert.equal(first.balances.get('cash').minorUnits, -6000);
  assert.equal(report(first).find(row => row.kind === 'expense' && row.categoryId === null).amount.minorUnits, 1000n);
  const shareId = JSON.stringify(['mixed', 'supporter']);
  await archive.recordReimbursement({
    payment: { id: 'deposit', date: sampleDate, accountId: 'cash', amount: parseMoney('25', 'EUR'), note: 'Rimborso di prova' },
    portions: [{ shareId, minorUnits: 2500 }],
  });
  const posted = await archive.snapshot();
  assert.equal(posted.balances.get('cash').minorUnits, -3500);
  assert.equal(shareProgress(posted.reimbursements).find(row => row.id === shareId).remaining, 1500);
  assert.equal(report(posted).find(row => row.kind === 'expense' && row.categoryId === null).amount.minorUnits, 1000n);
  assert.ok(!report(posted).some(row => row.kind === 'income'));

  await archive.saveMovement(sampleExpense('later', '20'), '', 'Salute');
  await archive.saveReimbursementShare('later', 'supporter', parseMoney('10', 'EUR'));
  await archive.saveReimbursementShare('mixed', 'supporter', parseMoney('40', 'EUR'), 'shared');
  const updated = await archive.snapshot();
  assert.equal(updated.reimbursements.shares.find(row => row.expense_id === 'later').treatment, 'personal');
  assert.equal(updated.reimbursements.people.find(person => person.id === 'supporter').preferred_treatment, 'shared');
  assert.equal(report(updated).find(row => row.kind === 'expense' && row.categoryId === null).amount.minorUnits, 2000n);

  const restored = open();
  await restored.archive.initialize();
  await restored.archive.restoreBackup(await archive.exportBackup());
  assert.deepEqual((await restored.archive.snapshot()).reimbursements, updated.reimbursements);
  restored.db.close();
  db.close();
});

test('schema 5 and backup version 4 preserve the existing shared-expense treatment', async () => {
  const { archive, db } = open();
  db.exec(migrations.slice(0, 5).join('\n'));
  db.exec('PRAGMA user_version = 5');
  db.prepare('INSERT INTO accounts (id, name, currency, type) VALUES (?, ?, ?, ?)').run('cash', 'Conto prova', 'EUR', 'asset');
  db.prepare('INSERT INTO movements (id, account_id, payload, tag) VALUES (?, ?, ?, ?)').run(
    'old', 'cash', JSON.stringify(sampleExpense('old')), '',
  );
  db.prepare('INSERT INTO people VALUES (?, ?)').run('old-person', 'Persona prova');
  db.prepare('INSERT INTO reimbursement_shares VALUES (?, ?, ?, ?)').run(
    JSON.stringify(['old', 'old-person']), 'old', 'old-person', 1250,
  );
  await archive.initialize();
  const migrated = await archive.snapshot();
  assert.equal(migrated.reimbursements.shares[0].treatment, 'shared');
  assert.equal(migrated.reimbursements.people[0].preferred_treatment, 'shared');
  const legacy = JSON.parse(await archive.exportBackup());
  legacy.version = 4;
  delete legacy.tables.people[0].preferred_treatment;
  delete legacy.tables.reimbursement_shares[0].treatment;
  const restored = open();
  await restored.archive.initialize();
  await restored.archive.restoreBackup(JSON.stringify(legacy));
  assert.deepEqual((await restored.archive.snapshot()).reimbursements, migrated.reimbursements);
  restored.db.close();
  db.close();
});

test('Wallet drain acknowledges only committed captures and preserves distinct identical purchases', async () => {
  const { archive, db } = open();
  await archive.initialize();
  const params = { merchant: 'Centro prova', amount: '8,40', currency: 'eur', date: '2026-07-11', cardAlias: 'Carta di prova' };
  const make = (id, fields = {}) => ({ id, name: walletDraftIntent, params: { ...params, ...fields } });
  const sequence = [
    make('retry-one', { transactionId: 'original' }), make('retry-two', { transactionId: 'original' }),
    make('another-payment', { amount: '1,234.56', currency: 'USD' }), make('different-payment'), make('unknown-amount', { currency: 'JPY', date: 'not-a-date' }),
  ];
  const acknowledged = [];
  let failed = false;
  const capture = draft => archive.captureDraft(draft);
  const ack = async id => { acknowledged.push(id); assert.ok((await archive.listDrafts()).length > 0); };
  assert.deepEqual(await receiveWalletDrafts([sequence[0]], async () => { failed = true; throw new Error('offline test'); }, ack),
    { received: 0, pending: 1 });
  assert.equal(failed, true);
  assert.deepEqual(acknowledged, []);
  await receiveWalletDrafts([sequence[0]], capture, async () => { throw new Error('native removal failed'); });
  const result = await receiveWalletDrafts(sequence, capture, ack);
  assert.equal(result.pending, 0);
  assert.equal(acknowledged.length, 5);
  const drafts = await archive.listDrafts();
  assert.equal(drafts.length, 4);
  assert.deepEqual(drafts.find(draft => draft.externalId.endsWith('another-payment')).details.amount, parseMoney('1234.56', 'USD'));
  const incomplete = drafts.find(draft => draft.externalId.endsWith('unknown-amount'));
  assert.equal(incomplete.details.amount, null);
  assert.equal(incomplete.details.date, null);
  assert.equal(incomplete.original.reportedCurrency, 'JPY');
  assert.equal(incomplete.original.reportedAmount, '8,40');
  assert.ok(drafts.every(draft => draft.details.accountId === null));
  assert.equal((await archive.snapshot()).entries.length, 0);
  db.close();
});

test('merchant alias rules select existing expense categories and remain editable offline', async () => {
  const { archive, db } = open();
  await archive.initialize();
  await archive.confirmImport(importFile());
  const category = (await archive.snapshot()).categories.find(item => item.name === 'Salute');
  await assert.rejects(archive.saveMerchantRule('Farmacia prova', 'missing'), /existing expense category/);
  await archive.saveMerchantRule('Farmacìa – PROVA ', category.id);
  const [rule] = await archive.listMerchantRules();
  assert.equal(rule.merchant_key, merchantKey(' Farmacia prova '));
  assert.equal(rule.categoryName, 'Salute');
  const account = (await archive.snapshot()).accounts.find(item => item.currency === 'EUR');
  const details = { date: sampleDate, amount: parseMoney('2', 'EUR'), accountId: account.id, merchant: 'Farmacia prova', note: '', category: rule.categoryName };
  const id = await archive.captureDraft({ source: 'manual', externalId: 'rule-test', details });
  await assert.rejects(archive.resolveDraft(id, details, undefined, 'missing'), /no longer available/);
  await archive.resolveDraft(id, details, undefined, rule.category_id);
  const target = open();
  await target.archive.initialize();
  await target.archive.restoreBackup(await archive.exportBackup());
  assert.deepEqual(await target.archive.listMerchantRules(), await archive.listMerchantRules());
  await target.archive.removeMerchantRule('FARMACIA—PROVA');
  assert.equal((await target.archive.listMerchantRules()).length, 0);
  target.db.close();
  db.close();
});

test('calendar exceptions and unique links are atomic, portable and leave recorded balances unchanged', async () => {
  const { archive, db } = open();
  db.exec(migrations.slice(0, 7).join('\n'));
  db.exec('PRAGMA user_version = 7');
  await archive.initialize();
  await addTestAccounts(archive);
  await archive.saveMovement(sampleExpense('actual', '42'), '', '');
  const date = parseAccountingDate('2026-07-31');
  const bill = { id: 'bill', account_id: 'cash', name: 'Bollette', kind: 'expense', frequency: 'monthly', starts_on: date, amount_minor: 4200, estimated: 1 };
  const insurance = { ...bill, id: 'insurance', frequency: 'once', name: 'Assicurazione' };
  await Promise.all([archive.saveRecurrence(bill), archive.saveRecurrence(bill), archive.saveRecurrence(insurance)]);
  const price = { recurrence_id: 'bill', date, amount_minor: 4000, skipped: 0, movement_id: null };
  await archive.saveOccurrence(price);
  const skipped = { ...price, skipped: 1 };
  await archive.saveOccurrence(skipped, price);
  await assert.rejects(archive.saveOccurrence({ ...price, amount_minor: 100 }, price), /Occurrence changed/);
  const linked = { ...price, movement_id: 'actual' };
  await archive.saveOccurrence(linked, skipped);
  await archive.saveOccurrence(linked, skipped);
  await assert.rejects(archive.saveOccurrence({ ...linked, recurrence_id: 'insurance' }), /UNIQUE/);
  await assert.rejects(archive.saveOccurrence({ ...price, date: parseAccountingDate('2026-08-30') }), /Invalid occurrence/);
  const snapshot = await archive.snapshot();
  assert.equal(snapshot.balances.get('cash').minorUnits, -4200);
  assert.equal(snapshot.entries.length, 1);
  assert.equal(calendarOccurrences(snapshot.recurrences, snapshot.occurrenceExceptions, date, date)
    .find(item => item.rule.id === 'bill').status, 'linked');

  const restored = open();
  await restored.archive.initialize();
  const backup = await archive.exportBackup();
  await restored.archive.restoreBackup(backup);
  assert.deepEqual(await restored.archive.calendar(), await archive.calendar());
  const corrupt = JSON.parse(backup);
  corrupt.tables.occurrence_exceptions[0].date = '2026-08-30';
  await assert.rejects(restored.archive.restoreBackup(JSON.stringify(corrupt)), /Invalid occurrence/);
  assert.equal(await restored.archive.exportBackup(), backup);

  await archive.deleteMovement('actual', 0);
  const reopened = await archive.snapshot();
  assert.equal(reopened.balances.get('cash').minorUnits, 0);
  assert.deepEqual(reopened.occurrenceExceptions.map(exception => ({ ...exception })), [price]);
  assert.equal(calendarOccurrences(reopened.recurrences, reopened.occurrenceExceptions, date, date)
    .find(item => item.rule.id === 'bill').status, 'pending');

  const legacy = JSON.parse(backup);
  legacy.version = 6;
  delete legacy.tables.recurrences;
  delete legacy.tables.occurrence_exceptions;
  await restored.archive.restoreBackup(JSON.stringify(legacy));
  assert.deepEqual(await restored.archive.calendar(), { recurrences: [], occurrenceExceptions: [] });
  assert.equal((await restored.archive.snapshot()).balances.get('cash').minorUnits, -4200);
  restored.db.close();
  db.close();
});

test('annual subscriptions survive backup and stop with recorded payments intact', async () => {
  const { archive, db } = open();
  const restored = open();
  try {
    await archive.initialize();
    await restored.archive.initialize();
    await addTestAccounts(archive);
    const start = parseAccountingDate('2028-02-29');
    const end = parseAccountingDate('2029-01-15');
    const renewal = parseAccountingDate('2029-02-28');
    const rule = { id: 'subscription', name: 'Annual service', account_id: 'cash', kind: 'expense', frequency: 'monthly',
      starts_on: start, amount_minor: 1900, estimated: 0, subscription_months: 12 };
    await archive.saveRecurrence(rule);
    assert.deepEqual(calendarOccurrences([rule], [], start, renewal).map(row => row.date), [start, renewal]);
    await archive.saveMovement({ ...sampleExpense('subscription-charge', '19'), date: renewal }, '', '');
    const link = { recurrence_id: rule.id, date: renewal, amount_minor: null, skipped: 0, movement_id: 'subscription-charge' };
    await archive.saveOccurrence(link);
    const [saved] = (await archive.calendar()).recurrences;
    await archive.updateSubscription(saved, { ends_before: end });
    await assert.rejects(archive.updateSubscription(saved, { amount_minor: 2100 }), /Subscription has changed/);
    const backup = await archive.exportBackup();
    await restored.archive.restoreBackup(backup);
    const snapshot = await restored.archive.snapshot();
    assert.equal(snapshot.balances.get('cash').minorUnits, -1900);
    assert.deepEqual(calendarOccurrences(snapshot.recurrences, snapshot.occurrenceExceptions, end, parseAccountingDate('2030-03-01'))
      .map(row => [row.date, row.status]), [[renewal, 'linked']]);
    await restored.archive.saveOccurrence({ ...link, movement_id: null }, link);
    await assert.rejects(restored.archive.saveOccurrence(link, { ...link, movement_id: null }), /Subscription has ended/);

    const legacy = JSON.parse(backup);
    legacy.version = 7;
    for (const row of legacy.tables.recurrences) {
      delete row.subscription_months;
      delete row.ends_before;
    }
    await restored.archive.restoreBackup(JSON.stringify(legacy));
    assert.equal((await restored.archive.calendar()).recurrences[0].subscription_months, null);
  } finally {
    restored.db.close();
    db.close();
  }
});

test('encrypted sync merges two offline draft confirmations into one debit and preserves a lost receipt across reopen', async () => {
  const { connectArchive, prepareArchiveProvisioning, syncArchive } = await import('../src/features/sync/client.ts');
  const { SyncHttpError } = await import('../src/features/sync/channel.ts');
  const folder = await mkdtemp(join(tmpdir(), 'quadra-sync-client-'));
  const filename = join(folder, 'first.db');
  let first = open(filename);
  const second = open();
  try {
    await Promise.all([first.archive.initialize(), second.archive.initialize()]);
    await addTestAccounts(first.archive);
    const details = { date: sampleDate, accountId: 'cash', amount: parseMoney('10', 'EUR'), merchant: 'Prova', note: '', category: '' };
    const draftId = await first.archive.captureDraft({ source: 'manual', externalId: 'sync-fixture', details });
    const random = { id: randomUUID, random: randomBytes };
    const { provisioning, recoveryCode } = prepareArchiveProvisioning(await first.archive.exportBackup(), random);
    let server = { ...provisioning, revision: 0 };
    const receipts = new Map();
    let loseReceipt = true;
    const remote = {
      async pull() { return server; },
      async push(write) {
        const previous = receipts.get(write.id);
        if (previous) { assert.deepEqual(write, previous.write); return { revision: previous.revision }; }
        if (write.expected !== server.revision) throw new SyncHttpError(409, 'archive_changed');
        server = { ...server, envelope: write.envelope, revision: write.expected + 1 };
        receipts.set(write.id, { write, revision: server.revision });
        if (loseReceipt) { loseReceipt = false; throw new Error('simulated outage'); }
        return { revision: server.revision };
      },
    };
    const a = await connectArchive(first.archive, remote, recoveryCode);
    const b = await connectArchive(second.archive, remote, recoveryCode);
    const aExpense = await first.archive.resolveDraft(draftId, details);
    const bExpense = await second.archive.resolveDraft(draftId, details);
    assert.notEqual(aExpense, bExpense);
    await assert.rejects(syncArchive(first.archive, remote, a.key, a.archiveId, random), /simulated outage/);
    const pending = (await first.archive.syncSnapshot()).checkpoint.attempt.write;
    first.db.close();
    first = open(filename);
    await first.archive.initialize();
    assert.deepEqual((await first.archive.syncSnapshot()).checkpoint.attempt.write, pending);
    assert.equal(await syncArchive(first.archive, remote, a.key, a.archiveId, random), 1);
    assert.equal(await syncArchive(second.archive, remote, b.key, b.archiveId, random), 1);
    const same = await second.archive.snapshot();
    assert.equal(same.entries.length, 1);
    assert.equal(same.entries[0].movement.id, aExpense);
    assert.equal(same.balances.get('cash').minorUnits, -1000);
    assert.equal(receipts.size, 1);
    await first.archive.saveMovement(sampleExpense('offline-first'), '', '');
    await second.archive.saveMovement(sampleExpense('offline-second'), '', '');
    await syncArchive(first.archive, remote, a.key, a.archiveId, random);
    await syncArchive(second.archive, remote, b.key, b.archiveId, random);
    await syncArchive(first.archive, remote, a.key, a.archiveId, random);
    const { backupsEqual } = await import('../src/features/sync/merge.ts');
    assert.equal(backupsEqual(await first.archive.exportBackup(), await second.archive.exportBackup()), true);
    assert.equal((await first.archive.snapshot()).entries.length, 3);
    const candidate = await second.archive.syncSnapshot();
    await second.archive.saveMovement(sampleExpense('intervening'), '', '');
    assert.equal(await second.archive.applySyncCheckpoint(candidate, null), false);
    await second.archive.restoreBackup(candidate.backup);
    assert.equal((await second.archive.syncSnapshot()).checkpoint, null);
  } finally {
    first.db.close();
    second.db.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test('key rotation survives lost acknowledgement and leaves intervening local movements pending', async () => {
  const { cancelUnsentKeyRotation, connectArchive, finishKeyRotation, prepareArchiveProvisioning, prepareKeyRotation, syncArchive } =
    await import('../src/features/sync/client.ts');
  const { db, archive } = open();
  try {
    await archive.initialize();
    await addTestAccounts(archive);
    const random = { id: randomUUID, random: randomBytes };
    const { provisioning, recoveryCode } = prepareArchiveProvisioning(await archive.exportBackup(), random);
    let server = { ...provisioning, revision: 0 };
    const remote = { pull: async () => server, push: async () => { throw new Error('Unexpected push'); } };
    const connection = await connectArchive(archive, remote, recoveryCode);
    await prepareKeyRotation(archive, remote, connection.key, connection.archiveId, random);
    await cancelUnsentKeyRotation(archive, connection.archiveId);
    assert.equal((await archive.syncSnapshot()).checkpoint.rotation, undefined);
    const prepared = await prepareKeyRotation(archive, remote, connection.key, connection.archiveId, random);
    await archive.saveMovement(sampleExpense('local-during-rotation'), '', '');

    let last;
    const rotate = async write => {
      if (last) {
        assert.deepEqual(write, last);
        return { revision: 1 };
      }
      last = write;
      server = { ...server, envelope: write.envelope, recovery: write.recovery, revision: 1 };
      throw new Error('simulated outage');
    };
    await assert.rejects(finishKeyRotation(archive, rotate, connection.archiveId, prepared.recoveryCode, async () => {}), /simulated outage/);
    const pending = (await archive.syncSnapshot()).checkpoint;
    assert.equal(pending.rotation.started, true);
    await assert.rejects(cancelUnsentKeyRotation(archive, connection.archiveId), /already started/);
    await assert.rejects(syncArchive(archive, remote, connection.key, connection.archiveId, random), /Finish key rotation first/);
    assert.equal(await finishKeyRotation(archive, rotate, connection.archiveId, prepared.recoveryCode, async () => {}), 1);
    const final = await archive.syncSnapshot();
    assert.equal(final.checkpoint.revision, 1);
    assert.equal(final.checkpoint.rotation, undefined);
    assert.match(final.backup, /local-during-rotation/);
    assert.doesNotMatch(final.checkpoint.base, /local-during-rotation/);
    await assert.rejects(connectArchive(archive, remote, recoveryCode));
    assert.equal((await connectArchive(archive, remote, prepared.recoveryCode)).archiveId, connection.archiveId);
  } finally { db.close(); }
});

test('archive sync leaves a transfer unchanged when one device deletes it and another edits it', async () => {
  const { mergeArchives, ArchiveMergeConflict } = await import('../src/features/sync/merge.ts');
  const { adoptRemoteCopy, connectArchive, prepareArchiveProvisioning, reviewRemoteCopy } = await import('../src/features/sync/client.ts');
  const { sealSyncBytes } = await import('../src/features/local-ledger/sync-encryption.ts');
  const a = open();
  const b = open();
  try {
    await Promise.all([a.archive.initialize(), b.archive.initialize()]);
    await addTestAccounts(a.archive);
    const transfer = {
      id: 'fx-synthetic', type: 'transfer', date: sampleDate, fromAccountId: 'cash', toAccountId: 'savings',
      fromAmount: parseMoney('10', 'EUR'), toAmount: parseMoney('12', 'USD'),
    };
    await a.archive.saveMovement(transfer, '', '');
    const base = await a.archive.exportBackup();
    await b.archive.restoreBackup(base);
    const { provisioning, recoveryCode } = prepareArchiveProvisioning(base, { id: randomUUID, random: randomBytes });
    let remoteState = { ...provisioning, revision: 0 };
    const remote = { pull: async () => remoteState, push: async () => { throw new Error('Unexpected push'); } };
    const connection = await connectArchive(b.archive, remote, recoveryCode);
    await a.archive.deleteMovement(transfer.id, 0);
    await b.archive.saveMovement({ ...transfer, toAmount: parseMoney('13', 'USD') }, '', '', 0, (await b.archive.snapshot()).generation);
    const [device, server] = await Promise.all([a.archive.exportBackup(), b.archive.exportBackup()]);
    assert.throws(() => mergeArchives(base, device, server),
      error => error instanceof ArchiveMergeConflict && error.tables.includes('movements'));
    assert.equal(await a.archive.exportBackup(), device);
    assert.equal(await b.archive.exportBackup(), server);
    remoteState = {
      ...remoteState, revision: 1,
      envelope: sealSyncBytes(Buffer.from(device), connection.key, randomBytes(12), connection.archiveId, { revision: 1 }),
    };
    const stale = await reviewRemoteCopy(b.archive, remote, connection.key, connection.archiveId);
    await b.archive.saveMovement(sampleExpense('local-during-review'), '', '');
    await assert.rejects(adoptRemoteCopy(b.archive, remote, connection.key, stale), /local copy changed/);
    const previous = await b.archive.exportBackup();
    const preview = await reviewRemoteCopy(b.archive, remote, connection.key, connection.archiveId);
    assert.equal(await adoptRemoteCopy(b.archive, remote, connection.key, preview), 1);
    assert.equal(await b.archive.exportBackup(), device);
    assert.equal(await b.archive.previousBackup(), previous);
  } finally { a.db.close(); b.db.close(); }
});

test('rejects a stale edit, deletion and bulk update after restoring the same movement ID and revision', async () => {
  const { archive, db } = open();
  try {
    await archive.initialize();
    await addTestAccounts(archive);
    const original = sampleExpense('same');
    await archive.saveMovement(original, '', '');
    const backup = JSON.parse(await archive.exportBackup());
    const before = await archive.snapshot();
    backup.tables.movements[0].payload = JSON.stringify({ ...original, note: 'nota del backup' });
    await archive.restoreBackup(JSON.stringify(backup));
    await assert.rejects(archive.saveMovement({ ...original, note: 'modifica vecchia' }, '', '', 0, before.generation), /Archive changed/);
    await assert.rejects(archive.deleteMovement(original.id, 0, before.generation), /Archive changed/);
    await assert.rejects(archive.updateMovementMetadata([{ id: original.id, revision: 0 }], { tag: 'vecchio' }, before.generation), /Archive changed/);
    const restored = await archive.snapshot();
    assert.equal(restored.entries[0].movement.note, 'nota del backup');
    await archive.saveMovement({ ...original, note: 'modifica nuova' }, '', '', 0, restored.generation);
  } finally {
    db.close();
  }
});

test('edits installments up to the principal and rolls back an excess on both transfer sides', async () => {
  const { archive, db } = open();
  try {
    await archive.initialize();
    await addTestAccounts(archive);
    for (const type of ['liability', 'asset']) {
      const id = 'loan-' + type;
      await archive.openPersonalLoan({ id, name: id, date: sampleDate, type, person: 'Persona prova', amount: parseMoney('100', 'EUR') });
      await archive.recordLoanSettlement({ id: type, loanId: id, cashAccountId: 'savings', date: sampleDate,
        amount: parseMoney('40', 'EUR'), cashAmount: parseMoney('44', 'USD') });
      const snapshot = await archive.snapshot();
      const { movement, revision } = snapshot.entries.find(entry => entry.movement.id === type);
      const update = value => type === 'liability'
        ? { ...movement, fromAmount: parseMoney(String(value * 110 / 100), 'USD'), toAmount: parseMoney(String(value), 'EUR') }
        : { ...movement, fromAmount: parseMoney(String(value), 'EUR'), toAmount: parseMoney(String(value * 110 / 100), 'USD') };
      await assert.rejects(archive.saveMovement(update(150), '', '', revision), /Payment exceeds remaining loan/);
      assert.deepEqual((await archive.snapshot()).balances, snapshot.balances);
      await archive.saveMovement(update(50), '', '', revision);
      assert.equal((await archive.snapshot()).balances.get(id).minorUnits, type === 'liability' ? -5000 : 5000);
      await archive.saveMovement(update(100), '', '', revision + 1);
      assert.equal((await archive.snapshot()).balances.get(id).minorUnits, 0);
    }
  } finally {
    db.close();
  }
});

test('a budget lasts from its month until it changes or ends, and keeps past months', async () => {
  const { archive, db } = open();
  try {
    await archive.initialize();
    await archive.saveBudget('2026-10', parseMoney('100', 'EUR'), null);
    await archive.saveBudget('2026-10', parseMoney('50', 'USD'), null);
    let budgets = (await archive.planning()).budgets;
    for (const month of ['2026-10', '2026-11', '2027-03']) {
      assert.deepEqual(budgetsForMonth(budgets, month).map(row => [row.currency, row.limit_minor]).sort(), [['EUR', 10000], ['USD', 5000]]);
    }
    assert.deepEqual(budgetsForMonth(budgets, '2026-09'), []);
    await archive.saveBudget('2026-12', parseMoney('120', 'EUR'), null);
    budgets = (await archive.planning()).budgets;
    assert.equal(budgetsForMonth(budgets, '2026-11').find(row => row.currency === 'EUR').limit_minor, 10000);
    assert.equal(budgetsForMonth(budgets, '2026-12').find(row => row.currency === 'EUR').limit_minor, 12000);
    assert.equal(budgetsForMonth(budgets, '2027-02').find(row => row.currency === 'EUR').limit_minor, 12000);
    await archive.endBudget('2027-01', 'EUR', null);
    budgets = (await archive.planning()).budgets;
    assert.equal(budgetsForMonth(budgets, '2026-12').some(row => row.currency === 'EUR'), true);
    assert.equal(budgetsForMonth(budgets, '2027-01').some(row => row.currency === 'EUR'), false);
    assert.equal(budgetsForMonth(budgets, '2027-01').some(row => row.currency === 'USD'), true);
    const copy = open();
    await copy.archive.initialize();
    await copy.archive.restoreBackup(await archive.exportBackup());
    assert.deepEqual((await copy.archive.planning()).budgets, budgets);
    copy.db.close();
  } finally {
    db.close();
  }
});

test('restores version 10 and backs up the end of an ordinary recurrence with linked history', async () => {
  const { archive, db } = open();
  try {
    await archive.initialize();
    await addTestAccounts(archive);
    const first = parseAccountingDate('2026-05-31');
    const end = parseAccountingDate('2026-06-01');
    const through = parseAccountingDate('2026-08-31');
    const rule = { id: 'ordinary', account_id: 'cash', name: 'Utenza di prova', kind: 'expense', frequency: 'monthly',
      starts_on: first, amount_minor: 40000, estimated: 0 };
    await archive.saveRecurrence(rule);
    await archive.saveMovement({ ...sampleExpense('first-bill', '400'), date: first }, '', '');
    await archive.saveOccurrence({ recurrence_id: rule.id, date: first, amount_minor: null, skipped: 0, movement_id: 'first-bill' });
    const legacy = JSON.parse(await archive.exportBackup());
    legacy.version = 10;
    for (const row of legacy.tables.recurrences) delete row.recurrence_ends_before;
    await archive.restoreBackup(JSON.stringify(legacy));
    const baseline = await archive.snapshot();
    assert.equal(calendarOccurrences(baseline.recurrences, baseline.occurrenceExceptions, first, through).length, 4);
    await archive.endRecurrence(baseline.recurrences[0], end, baseline.generation);
    await archive.restoreBackup(await archive.exportBackup());
    const restored = await archive.snapshot();
    assert.deepEqual(calendarOccurrences(restored.recurrences, restored.occurrenceExceptions, first, through)
      .map(item => [item.date, item.status]), [[first, 'linked']]);
    assert.equal(restored.entries[0].movement.id, 'first-bill');
  } finally {
    db.close();
  }
});

test('resolves duplicate import accounts, requires explicit archived use and revalidates the choice', async () => {
  const { archive, db } = open();
  try {
    await archive.initialize();
    const file = importFile(`${header}\n${first}\n`);
    const name = first.split(',')[2].replace(/^"|"$/g, '');
    for (const id of ['one', 'two']) await archive.saveAccount({ id, name, currency: 'EUR', type: 'asset' });
    assert.equal((await archive.prepareImport(file)).preview.rows[0].status, 'review');
    await archive.setAccountArchived('one', true);
    assert.equal((await archive.prepareImport(file)).preview.rows[0].movement.accountId, 'existing:two');
    await archive.setAccountArchived('two', true);
    assert.equal((await archive.prepareImport(file)).reviewRows[0].status, 'review');
    const chosen = { ...file, choices: { 2: { 'DAL CONTO': { id: 'one', archived: true } } } };
    assert.equal((await archive.prepareImport(chosen)).preview.rows[0].movement.accountId, 'existing:one');
    await archive.setAccountArchived('one', false);
    await assert.rejects(archive.confirmImport(chosen), /Review the selected import accounts/);
    await archive.setAccountArchived('one', true);
    assert.equal((await archive.confirmImport(chosen)).written, 1);
    const repeated = await archive.prepareImport(file);
    assert.equal(repeated.recorded, 1);
    assert.deepEqual(repeated.reviewRows, []);
    assert.deepEqual(await archive.confirmImport(file), { written: 0, skipped: 1, invalid: 0, review: 0 });
    assert.equal((await archive.undo(await archive.prepareUndo(file.id))), 1);
    assert.equal((await archive.snapshot()).balances.get('one').minorUnits, 0);
    const undone = await archive.prepareImport(file);
    assert.equal(undone.recorded, 0);
    assert.equal(undone.reviewRows[0].status, 'review');
    const otherAccount = { ...file, choices: { 2: { 'DAL CONTO': { id: 'two', archived: true } } } };
    assert.equal((await archive.confirmImport(otherAccount)).written, 1);
    assert.equal((await archive.snapshot()).entries[0].movement.accountId, 'two');
  } finally {
    db.close();
  }
});

test('personal defaults and person colours survive backup, and older backups restore without them', async () => {
  const { archive, db } = open();
  const restored = open();
  try {
    await archive.initialize();
    await restored.archive.initialize();
    await archive.saveAccount({ id: 'card', name: 'Carta demo', type: 'asset', currency: 'EUR' });
    const categoryId = await archive.createCategory('Ristoranti demo', 'expense');
    await archive.savePerson({ id: 'p1', name: 'Persona demo' });

    assert.equal(JSON.parse(await archive.exportBackup()).version, 11, 'nothing new in the archive keeps the old format');
    assert.deepEqual((await archive.snapshot()).preferences, {});
    await archive.savePerson({ id: 'p1', name: 'Persona demo', color: '#F5B935' });

    await archive.savePreference('default_account', 'card');
    await archive.savePreference('primary_currency', 'usd');
    await archive.savePreference('reimbursement_person', 'p1');
    await archive.savePreference('reimbursement_share', 'half');
    await archive.savePreference('month_start_day', '27');
    await archive.savePreference('last_category_expense', categoryId);
    const preferences = (await archive.snapshot()).preferences;
    assert.deepEqual(preferences, {
      default_account: 'card', primary_currency: 'USD', reimbursement_person: 'p1', reimbursement_share: 'half',
      month_start_day: '27', last_category_expense: categoryId,
    });

    const backup = await archive.exportBackup();
    assert.equal(JSON.parse(backup).version, 13);
    await restored.archive.restoreBackup(backup);
    const after = await restored.archive.snapshot();
    assert.equal(after.accounts.find(account => account.id === 'card').includeInTotal, 1);
    await archive.saveAccountOrder(['card']);
    await archive.setAccountFavorite('card', true);
    const ordered = await archive.exportBackup();
    assert.equal(JSON.parse(ordered).version, 14);
    await restored.archive.restoreBackup(ordered);
    const first = (await restored.archive.snapshot()).accounts[0];
    assert.equal(first.id, 'card');
    assert.equal(first.favorite, 1);
    const category = (await restored.archive.snapshot()).categories.find(item => item.id === categoryId);
    assert.equal(category.sort_order, 0);
    const second = await restored.archive.createCategory('Zeta demo', 'expense');
    await restored.archive.moveCategory(second, -1);
    const sorted = await restored.archive.exportBackup();
    assert.equal(JSON.parse(sorted).version, 15);
    await archive.restoreBackup(sorted);
    assert.deepEqual((await archive.snapshot()).categories.map(item => item.id), [second, categoryId]);
    assert.deepEqual((await restored.archive.snapshot()).manualRates, []);
    await archive.saveAccountDetails({ id: 'usd-demo', name: 'Carta demo', kind: 'card', icon: 'balance', color: '#ffffff',
      description: '', favorite: false, include: true, balance: parseMoney('12.50','USD'), date: '2026-06-26', manualRate: '1.25' });
    const manualBackup = await archive.exportBackup();
    assert.equal(JSON.parse(manualBackup).version, 16);
    await restored.archive.restoreBackup(manualBackup);
    const restoredDetails = await restored.archive.snapshot();
    assert.equal(restoredDetails.manualRates[0].account_id, 'usd-demo');
    assert.equal(restoredDetails.manualRates[0].units_per_eur, '1.25');
    assert.equal(restoredDetails.balances.get('usd-demo').minorUnits, 1250);

    assert.deepEqual(after.preferences, preferences);
    assert.equal(after.reimbursements.people[0].color, '#F5B935');

    // A backup written by the previous version has neither the table nor the colour.
    const previous = JSON.parse(backup);
    previous.version = 12;
    delete previous.tables.preferences;
    for (const row of previous.tables.people) delete row.color;
    const older = open();
    try {
      await older.archive.initialize();
      await older.archive.restoreBackup(JSON.stringify(previous));
      const legacy = await older.archive.snapshot();
      assert.deepEqual(legacy.preferences, {});
      assert.equal(legacy.reimbursements.people[0].color, null);
      assert.equal(legacy.reimbursements.people[0].name, 'Persona demo');
    } finally {
      older.db.close();
    }
  } finally {
    restored.db.close();
    db.close();
  }
});

test('personal defaults reject invalid values, missing targets and tampered backups', async () => {
  const { archive, db } = open();
  try {
    await archive.initialize();
    await archive.saveAccount({ id: 'card', name: 'Carta demo', type: 'asset', currency: 'EUR' });
    await assert.rejects(archive.savePreference('primary_currency', 'EURO'));
    await assert.rejects(archive.savePreference('reimbursement_share', 'most'));
    await assert.rejects(archive.savePreference('month_start_day', '31'));
    await assert.rejects(archive.savePreference('month_start_day', '0'));
    await assert.rejects(archive.savePreference('default_account', 'missing'), /does not exist/);
    await assert.rejects(archive.savePreference('reimbursement_person', 'missing'), /does not exist/);
    await assert.rejects(archive.savePreference('unknown_key', 'x'), /Invalid preference/);
    await assert.rejects(archive.savePerson({ id: 'p1', name: 'Persona demo', color: 'orange' }), /Invalid colour/);

    await archive.savePreference('default_account', 'card');
    await archive.savePreference('default_account', null);
    assert.deepEqual((await archive.snapshot()).preferences, {});

    await archive.savePreference('month_start_day', '5');
    const tampered = JSON.parse(await archive.exportBackup());
    tampered.tables.preferences[0].value = '40';
    await assert.rejects(archive.restoreBackup(JSON.stringify(tampered)), /invalid data/);
    tampered.tables.preferences[0] = { key: 'nonsense', value: 'x' };
    await assert.rejects(archive.restoreBackup(JSON.stringify(tampered)), /invalid data/);
    assert.deepEqual((await archive.snapshot()).preferences, { month_start_day: '5' });
  } finally {
    db.close();
  }
});

test('a default reimbursement share is computed from the expense in minor units', async () => {
  const { defaultReimbursementMinor } = await import('../src/domain/ledger/preferences.ts');
  assert.equal(defaultReimbursementMinor(1840, 'all'), 1840);
  assert.equal(defaultReimbursementMinor(1841, 'half'), 920);
  assert.equal(defaultReimbursementMinor(1840, 'none'), 0);
  assert.equal(defaultReimbursementMinor(1840, undefined), 0);
});


test('imports synthetic demo data into an independent archive', async () => {
  const personal = open();
  const demo = open();
  try {
    await personal.archive.initialize();
    await demo.archive.initialize();
    await personal.archive.saveAccount({ id: 'personal', name: 'Conto personale', currency: 'EUR', type: 'asset' });
    const before = await personal.archive.exportBackup();
    const outcome = await demo.archive.confirmImport(importFile(demoCsv(), 'demo.csv'));
    assert.equal(outcome.invalid, 0);
    assert.equal(outcome.review, 0);
    assert.ok(outcome.written > 50);
    const snapshot = await demo.archive.snapshot();
    assert.ok(snapshot.accounts.some(account => account.currency === 'USD'));
    assert.ok(snapshot.entries.some(entry => entry.movement.note === 'Volo per Luca'));
    assert.equal(await personal.archive.exportBackup(), before);
  } finally {
    personal.db.close();
    demo.db.close();
  }
});

test('Bilancio brings the balance exactly to the written value as expense, income or correction', async () => {
  const { db, archive } = open();
  await archive.initialize();
  await archive.confirmImport(importFile());
  const base = await archive.snapshot();
  const account = base.accounts.find(entry => entry.name === 'Conto Corrente');
  const start = base.balances.get(account.id).minorUnits;
  const period = { from: '2000-01-01', to: '2100-01-01' };
  const flows = snapshot => flowTotals(snapshot.entries.map(entry => entry.movement), period, 'EUR');
  const before = flows(base);

  // Lower than Quadra: an expense lowers the balance and shows in the analysis.
  const lower = start - 1250;
  await assert.rejects(archive.balanceAccount({ accountId: account.id, reported: parseMoney('1', 'EUR'), expectedBalance: start + 1, date: '2026-07-12', mode: 'expense' }), /changed/);
  await assert.rejects(archive.balanceAccount({ accountId: account.id, reported: moneyFromMinorUnits(lower, 'EUR'), expectedBalance: start, date: '2026-07-12', mode: 'income' }), /match/);
  await archive.balanceAccount({ accountId: account.id, reported: moneyFromMinorUnits(lower, 'EUR'), expectedBalance: start, date: '2026-07-12', mode: 'expense', categoryName: 'Altro' });
  let stored = await archive.snapshot();
  assert.equal(stored.balances.get(account.id).minorUnits, lower);
  assert.equal(flows(stored).expense.minorUnits - before.expense.minorUnits, 1250n);
  assert.equal(flows(stored).income.minorUnits, before.income.minorUnits);

  // Higher: an income raises it and shows as income.
  const higher = lower + 4000;
  await archive.balanceAccount({ accountId: account.id, reported: moneyFromMinorUnits(higher, 'EUR'), expectedBalance: lower, date: '2026-07-12', mode: 'income' });
  stored = await archive.snapshot();
  assert.equal(stored.balances.get(account.id).minorUnits, higher);
  assert.equal(flows(stored).income.minorUnits - before.income.minorUnits, 4000n);

  // A correction, up or down, reaches the value and leaves the analysis untouched.
  const analysis = flows(stored);
  for (const target of [higher - 999, higher + 150]) {
    const now = (await archive.snapshot()).balances.get(account.id).minorUnits;
    await archive.balanceAccount({ accountId: account.id, reported: moneyFromMinorUnits(target, 'EUR'), expectedBalance: now, date: '2026-07-12', mode: 'adjustment' });
    stored = await archive.snapshot();
    assert.equal(stored.balances.get(account.id).minorUnits, target);
  }
  assert.deepEqual(flows(stored), analysis);
  assert.equal(stored.entries.filter(entry => entry.movement.type === 'adjustment' && entry.movement.accountId === account.id).length, 2);

  // Same balance: nothing is written.
  const count = stored.entries.length;
  const now = stored.balances.get(account.id).minorUnits;
  await archive.balanceAccount({ accountId: account.id, reported: moneyFromMinorUnits(now, 'EUR'), expectedBalance: now, date: '2026-07-12', mode: 'adjustment' });
  assert.equal((await archive.snapshot()).entries.length, count);
  db.close();
});

test('restores a pre-receipt backup and keeps receipt attachments out of backups', async () => {
  const previous = open();
  await previous.archive.initialize();
  await addTestAccounts(previous.archive);
  const oldDetails = { date: sampleDate, amount: parseMoney('2.60', 'EUR'), accountId: 'cash', merchant: '', category: '', note: 'Nota sintetica' };
  const oldId = await previous.archive.captureDraft({ source: 'manual', externalId: 'draft-before-receipts', details: oldDetails });
  await previous.archive.captureDraft({ source: 'wallet', externalId: 'wallet-before-receipts', details: oldDetails });
  const backup = await previous.archive.exportBackup();
  assert.ok(JSON.parse(backup).version < 19);
  const current = open();
  await current.archive.initialize();
  await current.archive.restoreBackup(backup);
  assert.deepEqual(await current.archive.listDrafts(), await previous.archive.listDrafts());
  assert.equal(await current.archive.receiptPhoto('draft', oldId), undefined);

  const details = { ...oldDetails, merchant: 'Bottega della Cometa', category: 'Alimentari', note: '' };
  const syntheticPhoto = 'data:image/jpeg;base64,LOCAL-ONLY-TEST-PHOTO';
  const id = await current.archive.captureDraft({ source: 'receipt', externalId: 'receipt-test', details }, syntheticPhoto);
  assert.equal(await current.archive.receiptPhoto('draft', id), syntheticPhoto);
  assert.equal((await current.archive.snapshot()).balances.get('cash').minorUnits, 0);
  const receiptBackup = await current.archive.exportBackup();
  assert.equal(JSON.parse(receiptBackup).version, 19);
  assert.ok(!receiptBackup.includes(syntheticPhoto));

  await previous.archive.restoreBackup(receiptBackup);
  assert.equal((await previous.archive.listDrafts()).find(item => item.id === id).source, 'receipt');
  assert.equal(await previous.archive.receiptPhoto('draft', id), undefined);
  const movementId = await current.archive.resolveDraft(id, details);
  assert.equal(await current.archive.receiptPhoto('draft', id), undefined);
  assert.equal(await current.archive.receiptPhoto('movement', movementId), syntheticPhoto);
  assert.equal((await current.archive.listMerchantRules())[0].label, details.merchant);
  current.db.close();
  previous.db.close();
});

test('an account can change currency: its movements keep their figures and take the new currency', async () => {
  const { db, archive } = open();
  try {
    await archive.initialize();
    await archive.saveAccount({ id: 'wrong', name: 'Conto sbagliato', currency: 'EUR', type: 'asset' });
    await archive.saveAccount({ id: 'other', name: 'Altro conto', currency: 'EUR', type: 'asset' });
    await archive.saveMovement({ id: 'in', type: 'income', accountId: 'wrong', date: '2026-11-02', amount: { currency: 'EUR', minorUnits: 12000 }, note: 'Lavoro' }, '', 'Freelance');
    await archive.saveMovement({ id: 'move', type: 'transfer', fromAccountId: 'wrong', toAccountId: 'other', date: '2026-11-03',
      fromAmount: { currency: 'EUR', minorUnits: 2000 }, toAmount: { currency: 'EUR', minorUnits: 2000 }, note: '' }, '', '');
    await archive.changeAccountCurrency('wrong', 'USD');
    const snapshot = await archive.snapshot();
    assert.equal(snapshot.accounts.find(account => account.id === 'wrong').currency, 'USD');
    assert.deepEqual(snapshot.balances.get('wrong'), { currency: 'USD', minorUnits: 10000 });
    assert.deepEqual(snapshot.balances.get('other'), { currency: 'EUR', minorUnits: 2000 });
    const transfer = snapshot.entries.find(entry => entry.movement.id === 'move').movement;
    assert.equal(transfer.fromAmount.currency, 'USD');
    assert.equal(transfer.toAmount.currency, 'EUR');
    // A currency with other decimals would change what the figures mean: refused while there are movements.
    await assert.rejects(() => archive.changeAccountCurrency('wrong', 'JPY'));
  } finally {
    db.close();
  }
});

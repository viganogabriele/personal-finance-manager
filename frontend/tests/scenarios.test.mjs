import assert from 'node:assert/strict';
import test from 'node:test';

import { parseAccountingDate } from '../src/domain/ledger/accounting-date.ts';
import { parseMoney } from '../src/domain/ledger/money.ts';
import { canAfford, horizonEnd, itemDates, projectScenario, validateScenario } from '../src/domain/ledger/scenarios.ts';

const from = parseAccountingDate('2026-11-02');
const account = { id: 'cc', name: 'Conto Corrente', currency: 'EUR', type: 'asset', archived: false };
const other = { id: 'save', name: 'Risparmi', currency: 'EUR', type: 'asset', archived: false };
const rule = (id, fields) => ({ id, account_id: 'cc', name: id, kind: 'expense', frequency: 'monthly', starts_on: '2026-01-01', amount_minor: 0,
  estimated: 0, subscription_months: null, ends_before: null, recurrence_ends_before: null, cadence: null, ...fields });
const opening = (id, amount) => ({ id: `open-${id}`, type: 'opening', accountId: id, date: parseAccountingDate('2026-10-01'), amount: parseMoney(amount, 'EUR') });

test('horizons: 30 days, then 3, 6 and 12 months from today', () => {
  assert.equal(horizonEnd(from, '30d'), '2026-12-01');
  assert.equal(horizonEnd(from, '3m'), '2027-02-01');
  assert.equal(horizonEnd(from, '12m'), '2027-11-01');
  // A date that does not exist ends on the last day of that month.
  assert.equal(horizonEnd(parseAccountingDate('2026-08-31'), '6m'), '2027-02-28');
  assert.equal(horizonEnd(parseAccountingDate('2026-01-31'), '3m'), '2026-04-30');
  assert.equal(horizonEnd(parseAccountingDate('2028-02-29'), '12m'), '2029-02-28');
  assert.equal(horizonEnd(parseAccountingDate('2026-03-15'), '3m'), '2026-06-14');
  assert.deepEqual(itemDates({ date: '2026-01-31', repeat: 'monthly' }, parseAccountingDate('2026-01-01'), parseAccountingDate('2026-04-30')),
    ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
});

test('the 530 € case of the roadmap: 420 € of bills before the salary, then a 180 € what-if', () => {
  const input = {
    account, accounts: [account, other], movements: [opening('cc', '530'), opening('save', '5000')],
    recurrences: [
      rule('Bollette', { frequency: 'once', starts_on: '2026-11-10', amount_minor: 42000 }),
      rule('Stipendio', { kind: 'income', starts_on: '2026-01-27', amount_minor: 200000 }),
    ],
    exceptions: [], from, through: horizonEnd(from, '30d'),
  };
  const base = projectScenario(input);
  assert.equal(base.opening.minorUnits, 53000);
  assert.deepEqual([base.min.minorUnits, base.minDate], [11000, '2026-11-10']);
  const scenario = validateScenario({ id: 's', name: 'Spesa imprevista', accountId: 'cc', removed: [],
    items: [{ id: 'i', kind: 'expense', name: 'Riparazione', date: parseAccountingDate('2026-11-20'), amountMinor: 18000, repeat: 'once' }] },
  new Map([[account.id, account]]));
  const what = projectScenario(input, scenario);
  assert.deepEqual([what.min.minorUnits, what.minDate], [-7000, '2026-11-20']);
  // The other account and the ledger are untouched: the base projection is the same after the scenario.
  assert.deepEqual(projectScenario(input).min, base.min);
  // "Posso permettermi 180 € il 20?" No, the lowest point is −70 €. 100 € yes, 10 € left.
  assert.deepEqual(canAfford(input, undefined, 18000, parseAccountingDate('2026-11-20')), { yes: false, min: what.min, minDate: '2026-11-20' });
  const small = canAfford(input, undefined, 10000, parseAccountingDate('2026-11-20'));
  assert.deepEqual([small.yes, small.min.minorUnits], [true, 1000]);
  // After the salary it fits.
  assert.equal(canAfford(input, undefined, 18000, parseAccountingDate('2026-11-28')).yes, true);
  assert.throws(() => canAfford(input, undefined, 18000, parseAccountingDate('2026-12-15')));
});

test('12 months with yearly recurrences, a monthly what-if and a subscription taken away', () => {
  const input = {
    account, accounts: [account], movements: [opening('cc', '1000')],
    recurrences: [
      rule('Assicurazione', { cadence: 'yearly', starts_on: '2026-03-15', amount_minor: 60000 }),
      rule('Giornale', { subscription_months: 12, starts_on: '2026-06-01', amount_minor: 7900 }),
      rule('Stipendio', { kind: 'income', starts_on: '2026-01-27', amount_minor: 150000 }),
      rule('Affitto', { starts_on: '2026-01-01', amount_minor: 140000 }),
    ],
    exceptions: [], from, through: horizonEnd(from, '12m'),
  };
  const base = projectScenario(input);
  const changes = base.days.flatMap(day => day.changes);
  assert.equal(changes.filter(change => change.label === 'Assicurazione').length, 1);
  assert.equal(changes.filter(change => change.label === 'Giornale').length, 1);
  assert.equal(changes.filter(change => change.label === 'Stipendio').length, 12);
  // 1000 + 12 × (1500 − 1400) − 600 − 79 = 1521 at the end of the year.
  assert.equal(base.days.at(-1).closing.minorUnits, 152100);
  const car = { id: 'car', name: 'Auto nuova', accountId: 'cc', removed: ['Giornale'],
    items: [{ id: 'rata', kind: 'expense', name: 'Rata auto', date: parseAccountingDate('2026-12-05'), amountMinor: 25000, repeat: 'monthly' }] };
  const withCar = projectScenario(input, car);
  assert.equal(withCar.days.flatMap(day => day.changes).filter(change => change.label === 'Rata auto').length, 11);
  assert.equal(withCar.days.at(-1).closing.minorUnits, 152100 + 7900 - 11 * 25000);
  assert.ok(withCar.min.minorUnits < base.min.minorUnits);
});

test('a scenario is checked before it is saved', () => {
  const accounts = new Map([[account.id, account]]);
  const valid = { id: 's', name: 'Prova', accountId: 'cc', items: [], removed: [] };
  assert.doesNotThrow(() => validateScenario(valid, accounts));
  assert.throws(() => validateScenario({ ...valid, name: ' ' }, accounts));
  assert.throws(() => validateScenario({ ...valid, accountId: 'missing' }, accounts));
  const item = { id: 'i', kind: 'expense', name: 'x', date: '2026-11-10', amountMinor: 0, repeat: 'once' };
  assert.throws(() => validateScenario({ ...valid, items: [item] }, accounts));
  assert.throws(() => validateScenario({ ...valid, items: [{ ...item, amountMinor: 1, date: '2026-02-30' }] }, accounts));
  assert.throws(() => validateScenario({ ...valid, items: [{ ...item, amountMinor: 1, repeat: 'weekly' }] }, accounts));
  assert.throws(() => validateScenario({ ...valid, removed: ['a', 'a'] }, accounts));
  assert.throws(() => validateScenario({ ...valid, removed: Array.from({ length: 201 }, (_, index) => `r${index}`) }, accounts));
  // Unknown fields are dropped and names trimmed.
  assert.deepEqual(validateScenario({ ...valid, extra: 1, items: [{ ...item, amountMinor: 1, name: ' x ', note: 'y' }] }, accounts).items,
    [{ id: 'i', kind: 'expense', name: 'x', date: '2026-11-10', amountMinor: 1, repeat: 'once' }]);
});

test('scenarios are saved in the archive, travel in backup v22 and sync, and never touch the ledger', async () => {
  const { randomUUID } = await import('node:crypto');
  const { DatabaseSync } = await import('node:sqlite');
  const { LedgerArchive } = await import('../src/features/local-ledger/archive.ts');
  const { mergeArchives } = await import('../src/features/sync/merge.ts');
  const open = () => {
    const db = new DatabaseSync(':memory:');
    return { db, archive: new LedgerArchive({
      async execAsync(sql) { db.exec(sql); },
      async getAllAsync(sql, ...params) { return db.prepare(sql).all(...params); },
      async runAsync(sql, ...params) { return db.prepare(sql).run(...params); },
    }, randomUUID) };
  };
  const local = open();
  const remote = open();
  try {
    await local.archive.initialize();
    await remote.archive.initialize();
    await local.archive.saveAccount({ id: 'cc', name: 'Conto Corrente', currency: 'EUR', type: 'asset' });
    // Without scenarios the backup keeps the older format (no table).
    const older = await local.archive.exportBackup();
    assert.ok(JSON.parse(older).version < 22);
    assert.equal(JSON.parse(older).tables.forecast_scenarios, undefined);
    await remote.archive.restoreBackup(older);
    assert.deepEqual((await remote.archive.snapshot()).scenarios, []);

    const scenario = { id: 'car', name: ' Auto nuova ', accountId: 'cc', removed: ['Giornale', 'Giornale'],
      items: [{ id: 'rata', kind: 'expense', name: 'Rata', date: parseAccountingDate('2026-12-05'), amountMinor: 25000, repeat: 'monthly' }] };
    await assert.rejects(local.archive.saveScenario({ ...scenario, accountId: 'missing' }));
    const before = (await local.archive.snapshot()).entries.length;
    await local.archive.saveScenario(scenario);
    let snapshot = await local.archive.snapshot();
    assert.deepEqual(snapshot.scenarios, [{ ...scenario, name: 'Auto nuova', removed: ['Giornale'] }]);
    assert.equal(snapshot.entries.length, before);
    const backup = await local.archive.exportBackup();
    assert.equal(JSON.parse(backup).version, 22);

    // The other device adds its own scenario; the merge keeps both.
    await remote.archive.saveScenario({ id: 'trip', name: 'Viaggio', accountId: 'cc', removed: [], items: [] });
    const merged = mergeArchives(older, backup, await remote.archive.exportBackup());
    await local.archive.restoreBackup(merged);
    snapshot = await local.archive.snapshot();
    assert.deepEqual(snapshot.scenarios.map(item => item.id), ['car', 'trip']);

    // A damaged scenario is refused by the restore.
    const broken = JSON.parse(backup);
    broken.tables.forecast_scenarios[0].details = JSON.stringify({ items: [{ id: 'x' }], removed: [] });
    await assert.rejects(remote.archive.restoreBackup(JSON.stringify(broken)), /invalid data/);

    await local.archive.deleteScenario('car');
    assert.deepEqual((await local.archive.snapshot()).scenarios.map(item => item.id), ['trip']);
  } finally {
    local.db.close();
    remote.db.close();
  }
});

test('"Posso permettermelo?" looks from the day of the expense on, not at a low point before it', () => {
  const input = {
    account, accounts: [account], movements: [{ ...opening('cc', '1'), amount: parseMoney('50', 'EUR'), type: 'opening' },
      { id: 'big', type: 'expense', accountId: 'cc', date: parseAccountingDate('2026-11-01'), amount: parseMoney('100', 'EUR') }],
    recurrences: [rule('Stipendio', { kind: 'income', starts_on: '2026-01-20', amount_minor: 200000 })],
    exceptions: [], from, through: horizonEnd(from, '3m'),
  };
  // Today the account is at −50 €; after the salary on the 20th a 10 € expense fits.
  const after = canAfford(input, undefined, 1000, parseAccountingDate('2026-11-25'));
  assert.deepEqual([after.yes, after.min.minorUnits, after.minDate], [true, 194000, '2026-11-25']);
  assert.equal(canAfford(input, undefined, 1000, parseAccountingDate('2026-11-10')).yes, false);
});

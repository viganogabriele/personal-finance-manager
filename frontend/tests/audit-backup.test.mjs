import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import { backupColumns, parseBackup } from '../src/features/local-ledger/backup.ts';
import { migrations } from '../src/features/local-ledger/schema.ts';
import { openLedger } from './audit-ledger-helpers.mjs';

const january = '2024-01-31';
const february = '2024-02-01';
const account = { id: 'eur', name: 'Conto prova', currency: 'EUR', type: 'asset', archived: 0, opened_on: january };
const category = { id: 'meal', name: 'Cena prova', type: 'expense' };
const person = { id: 'person', name: 'Persona prova' };
const shareId = JSON.stringify(['expense', person.id]);
const batch = 'a'.repeat(64);

function movementRow(id, type, accountId, minorUnits, date, categoryId) {
  const movement = { id, type, accountId, date, amount: { minorUnits, currency: 'EUR' }, categoryId };
  return { id, account_id: accountId, other_account_id: null, category_id: categoryId ?? null,
    payload: JSON.stringify(movement), tag: 'sintetico', revision: 2 };
}

function fixture(version) {
  const tables = {
    accounts: [account],
    categories: [category],
    movements: [
      movementRow('expense', 'expense', 'eur', 3000, january, 'meal'),
      movementRow('adjustment', 'adjustment', 'eur', -200, january),
    ],
    movement_links: [{ movement_id: 'expense', link_id: 'synthetic-link' }],
    import_batches: [{ id: batch, filename: 'sintetico.csv', created_at: '2024-01-31T12:00:00Z' }],
    import_rows: [{ batch_id: batch, line: 2, state: 'recorded', fingerprint: '["synthetic"]',
      source: '{"line":2}', movement_id: 'expense' }],
    reconciliations: [{ id: 'check', account_id: 'eur', date: january, declared_minor: -3200,
      adjustment_minor: -200, movement_id: 'adjustment' }],
  };
  if (version >= 2) {
    tables.movements.push({ id: 'transfer', account_id: 'eur', other_account_id: 'savings', category_id: null,
      payload: JSON.stringify({ id: 'transfer', type: 'transfer', date: february, fromAccountId: 'eur',
        toAccountId: 'savings', fromAmount: { currency: 'EUR', minorUnits: 500 },
        toAmount: { currency: 'EUR', minorUnits: 500 } }), tag: '', revision: 0 });
    tables.accounts.push({ ...account, id: 'savings', name: 'Risparmi prova' });
    tables.budgets = [{ id: '["2024-01","EUR","meal"]', month: '2024-01', currency: 'EUR', category_id: 'meal', limit_minor: 8000 }];
    tables.savings_goals = [{ id: 'goal', name: 'Obiettivo prova', account_id: 'savings', target_minor: 10000 }];
    tables.savings_allocations = [{ goal_id: 'goal', movement_id: 'transfer' }];
  }
  if (version >= 3) {
    tables.movements.push(movementRow('payment', 'income', 'eur', 800, february));
    tables.people = [{ ...person, ...(version >= 5 ? { preferred_treatment: 'personal' } : {}) }];
    tables.reimbursement_shares = [{ id: shareId, expense_id: 'expense', person_id: person.id, minor_units: 1000,
      ...(version >= 5 ? { treatment: 'personal' } : {}) }];
    tables.reimbursement_receipts = [{ payment_id: 'payment', share_id: shareId, minor_units: 800 }];
  }
  if (version >= 4) {
    const details = JSON.stringify({ date: january, accountId: 'eur', merchant: 'Cena prova', note: '', category: '',
      amount: { currency: 'EUR', minorUnits: 3000 } });
    tables.payment_drafts = [{ id: 'draft', source: 'manual', external_id: 'draft-origin', original: details,
      details, created_at: '2024-01-31T12:00:00Z', status: 'pending', movement_id: null }];
  }
  if (version >= 6) tables.merchant_rules = [{ merchant_key: 'cena prova', label: 'Cena prova', category_id: 'meal' }];
  if (version >= 7) {
    const recurrence = { id: 'rule', account_id: 'eur', name: 'Quota prova', kind: 'expense',
      frequency: 'monthly', starts_on: february, amount_minor: 3000, estimated: 0 };
    tables.recurrences = [{ ...recurrence,
      ...(version >= 8 ? { subscription_months: 1, ends_before: '2024-08-01' } : {}),
      ...(version >= 11 ? { recurrence_ends_before: null } : {}) }];
    if (version >= 11) tables.recurrences.push({ ...recurrence, id: 'ordinary', subscription_months: null,
      ends_before: null, recurrence_ends_before: '2024-09-01' });
    tables.occurrence_exceptions = [{ recurrence_id: 'rule', date: february, amount_minor: null, skipped: 1, movement_id: null }];
  }
  if (version >= 9) {
    tables.accounts.push({ ...account, id: 'loan', name: 'Prestito prova', type: 'liability' });
    tables.movements.push(movementRow('loan', 'opening', 'loan', -900, january));
    tables.personal_loans = [{ account_id: 'loan', person_id: person.id }];
  }
  if (version >= 10) tables.categories = [{ ...category, icon: 'food', color: '#667788' }];
  if (version >= 12) tables.categories[0].archived = 1;
  if (version >= 13) {
    tables.people[0].color = '#112233';
    tables.preferences = [{ key: 'month_start_day', value: '12' }];
  }
  if (version >= 14) tables.accounts = tables.accounts.map(row => ({ ...accountDefaults, ...row,
    kind: 'bank', include_in_total: 0, favorite: 1, sort_order: 2, description: 'Descrizione prova', icon: 'bank', color: '#334455' }));
  if (version >= 15) tables.categories[0].sort_order = 4;
  if (version >= 16) {
    tables.accounts.push({ ...accountDefaults, ...account, id: 'kwd', name: 'Valuta prova', currency: 'KWD' });
    tables.reference_rates = [{ account_id: 'kwd', date: february, currency: 'KWD', units_per_eur: '0.34', source: 'manual' }];
  }
  if (version >= 17) {
    tables.budgets = [{ id: '["2024-01","EUR","meal"]', month: '2024-01', currency: 'EUR', category_id: 'meal', limit_minor: 8000, ends_month: '2024-03' },
      { id: '["2024-03","EUR","meal"]', month: '2024-03', currency: 'EUR', category_id: 'meal', limit_minor: 9000, ends_month: null }];
  }
  if (version >= 18) {
    tables.recurrences = tables.recurrences.map(row => ({ ...row, cadence: null }));
    tables.recurrences.push({ id: 'weekly-rule', account_id: 'eur', name: 'Spesa settimanale', kind: 'expense', frequency: 'monthly',
      starts_on: february, amount_minor: 2500, estimated: 0, subscription_months: null, ends_before: null, recurrence_ends_before: null, cadence: 'weekly' });
  }
  return tables;
}

const accountDefaults = { kind: null, include_in_total: 1, favorite: 0, sort_order: null, description: null, icon: null, color: null };
const restoreDefaults = {
  accounts: { ...accountDefaults, matures_on: null, maturity_minor: null, space_id: null },
  movements: { created_by: null, security_id: null },
  categories: { icon: null, color: null, archived: 0, sort_order: 0 },
  people: { preferred_treatment: 'shared', color: null },
  reimbursement_shares: { treatment: 'shared' },
  budgets: { ends_month: null },
  recurrences: { subscription_months: null, ends_before: null, recurrence_ends_before: null, cadence: null },
};

function comparableRows(rows) {
  return rows.map(row => JSON.stringify(Object.entries(row).sort())).sort();
}

for (let version = 1; version <= 18; version++) {
  test(`restores the original fields and legacy defaults of backup version ${version}`, async t => {
    const { db, archive } = await openLedger(t);
    const tables = fixture(version);
    await archive.restoreBackup(JSON.stringify({ format: 'quadra-local-archive', version, tables }));
    const reexported = parseBackup(await archive.exportBackup());
    for (const table of Object.keys(backupColumns)) {
      const expected = comparableRows((tables[table] ?? []).map(row => ({ ...restoreDefaults[table], ...row })));
      assert.deepEqual(comparableRows(db.prepare(`SELECT * FROM ${table}`).all()), expected, table);
      assert.deepEqual(comparableRows(reexported[table]), expected, `re-exported ${table}`);
    }
    const { balances } = await archive.snapshot();
    assert.equal(balances.get('eur').minorUnits, -3200 - (version >= 2 ? 500 : 0) + (version >= 3 ? 800 : 0));
    if (version >= 2) assert.equal(balances.get('savings').minorUnits, 500);
    if (version >= 9) assert.equal(balances.get('loan').minorUnits, -900);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  });
}

test('migration columns match backupColumns and only known local tables are excluded', async t => {
  const { db } = await openLedger(t);
  const localOnly = ['archive_generation', 'local_receipt_photos', 'rate_refresh', 'restore_history', 'space_links', 'sync_checkpoint'];
  const actualTables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all().map(row => row.name);
  assert.deepEqual(actualTables, [...Object.keys(backupColumns), ...localOnly].sort());
  for (const [table, columns] of Object.entries(backupColumns)) {
    const actualColumns = db.prepare('SELECT name FROM pragma_table_info(?) ORDER BY name').all(table).map(row => row.name);
    assert.deepEqual(actualColumns, [...columns].sort(), table);
  }
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, migrations.length);
});

test('keeps the published migrations unchanged and in their original order', () => {
  // SHA-256 of each SQL body as published on main through d0b494e.
  const published = [
    '427d481f9d2ff19ab7e79c093e81c29af32aa71fdbc59c53c3d2fe685bfb4672',
    'a1ef5906cdfc5d2648c7da21e93ca613c9567d227e5e5c8f48c83233905e455b',
    '7f6ad82df43f80c6fe7253bf5922bddd9f97fd5f40532661b008fca68e636645',
    'ca397e39e6d8f3e9ff879fa3bc9373b6496a054bb6d6232eb2f0f21e7183e2a9',
    'bec753d19361f4cd44e6932a978eda439b4e1f3a46028d58406b14c6078a3634',
    'be97f5c139a213953c9b3dd78550a5d3a86920be7f2c86e336b4ac7d291e1689',
    'e942ccb49116415971090c816748edcc7e5c526099e5f6fe22a64b3a57cf3de0',
    '48088684cb016f2968986e41c8f4e5308e48f255b0d880a4d52d1fc92494dc55',
    '49bfa36b079bae647c406420e0ac0a69506ba520fcdd6be4c4ff77c9fd24edc9',
    'd30d0d0f364a39df8071d4c101f268530ded4fa96885affbbad321e0b156bc8f',
    '22441984da2c325b5d7cc71a233ebe144546a9960e8650efb4372f18a2017e41',
    'ac2276f3eb3038acf940e5adc858de1da72c0f767eacf8d86768a46a631c084d',
    '68c5db781fa86144419fef3f5ce35bc0278e76a2a0b4c0128348a25842882e86',
    'e3d6ffe1f4c24d7d19d6c6e81c3bf3ee5db1ee08e061333184da2093a1c4187b',
    'b36c16d32cc53143765bc2d04d66e477deff900127d9e83854948d4dadf27b70',
    '2f6394c9c4345ac1ef5f6566359572f57bd3c92ec4e4ac8406461df69b4e9ceb',
    '82491c803429d63dd11e308d6e74003567d5f3486bc92dc781066f4c0c80751b',
    '28afa5526de7a81066df29b1b37d2192964ed651ac108427ddc3688959ceb7c5',
    '30a85c80e7ecb75c24bf40234de5ec59aebeca4f1f2dfe46858ede53ae32ad8b',
    '1758f22651bd8a82aa1ac4790ce746ea5962d51f6bddc4bcc1c4399f5dad1f43',
  ];
  const actual = migrations.slice(0, published.length).map(sql => createHash('sha256').update(sql).digest('hex'));
  assert.deepEqual(actual, published);
});

test('a version 16 backup of single-month budgets becomes a chain that lasts until the next change', async t => {
  const { archive } = await openLedger(t);
  const tables = fixture(16);
  const row = (month, limit) => ({ id: JSON.stringify([month, 'EUR', 'meal']), month, currency: 'EUR', category_id: 'meal', limit_minor: limit });
  tables.budgets = [row('2024-03', 9000), row('2024-01', 8000)];
  await archive.restoreBackup(JSON.stringify({ format: 'quadra-local-archive', version: 16, tables }));
  const budgets = (await archive.planning()).budgets;
  assert.deepEqual(budgets.map(item => [item.month, item.limit_minor, item.ends_month]), [['2024-03', 9000, null], ['2024-01', 8000, '2024-03']]);
});

for (let version = 1; version <= migrations.length; version++) {
  test(`upgrades database schema ${version} in sequence without losing its account`, async t => {
    const { db, archive } = await openLedger(t, version);
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, migrations.length);
    assert.equal((await archive.snapshot()).balances.get('legacy').minorUnits, 0);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  });
}

test('rejects backup versions outside the supported range', () => {
  for (const version of [0, 26, 1.5]) {
    assert.throws(() => parseBackup(JSON.stringify({ format: 'quadra-local-archive', version, tables: {} })), /Unsupported backup version/);
  }
});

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

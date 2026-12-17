import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';

import { canEditSpace, canViewSpace, memberSpendingBreakdown } from '../src/domain/ledger/spaces.ts';
import { parseBackup } from '../src/features/local-ledger/backup.ts';
import { extractSharedSpaceBackup, syncSharedSpace } from '../src/features/sync/shared-space.ts';
import { csvHeader, importFile, openLedger } from './audit-ledger-helpers.mjs';

test('restores a version 22 backup cleanly into a version 23 archive with spaces schema', async t => {
  const { archive } = await openLedger(t);
  await archive.confirmImport(importFile(csvHeader + '\n05.12.2026,Spesa,Conto Personale,Cibo,15.00,EUR,15.00,EUR,,Pranzo'));
  await archive.saveScenario({ id: 'sc-1', name: 'Prova', accountId: (await archive.snapshot()).accounts[0].id, items: [], removed: [] });
  const v22 = await archive.exportBackup();
  assert.equal(JSON.parse(v22).version, 22);

  const { archive: restored } = await openLedger(t);
  await restored.restoreBackup(v22);
  const snap = await restored.snapshot();
  assert.equal(snap.accounts.length, 1);
  assert.equal(snap.accounts[0].spaceId, null);
  assert.equal(snap.spaces.length, 0);
  assert.equal(snap.scenarios.length, 1);
});

test('two users edit the same shared account via encrypted space sync while personal accounts stay private', async t => {
  const spaceId = 'space-casa';
  const spaceKey = randomBytes(32);
  const aliceMember = { spaceId, memberId: 'alice', label: 'Alice', role: 'owner', status: 'active', createdAt: '2026-12-01T10:00:00Z' };
  const bobMember = { spaceId, memberId: 'bob', label: 'Bob', role: 'editor', status: 'active', createdAt: '2026-12-01T10:05:00Z' };
  const viewerMember = { spaceId, memberId: 'carlo', label: 'Carlo', role: 'viewer', status: 'active', createdAt: '2026-12-01T10:10:00Z' };

  assert.equal(canEditSpace(aliceMember), true);
  assert.equal(canEditSpace(bobMember), true);
  assert.equal(canViewSpace(viewerMember), true);
  assert.equal(canEditSpace(viewerMember), false);

  // Encrypted remote space store: only sees opaque ciphertext envelopes.
  let remote = null;
  const transport = {
    pull: async id => (remote && remote.spaceId === id ? remote : null),
    push: async write => {
      const currentRev = remote?.revision ?? 0;
      assert.equal(write.expected, currentRev);
      // Verify server never sees plaintext account or movement names.
      const serialized = JSON.stringify(write.envelope);
      assert.equal(serialized.includes('Conto Casa'), false);
      assert.equal(serialized.includes('Privato'), false);
      remote = { spaceId: write.spaceId, revision: currentRev + 1, envelope: write.envelope };
      return { revision: remote.revision };
    },
  };

  // Alice sets up the shared space "Casa" with "Conto Casa" and her own private account.
  const { archive: alice } = await openLedger(t);
  await alice.saveSpace({ id: spaceId, name: 'Casa', kind: 'shared', createdAt: '2026-12-01T10:00:00Z' });
  await alice.saveSpaceMember(aliceMember);
  await alice.saveSpaceMember(bobMember);
  await alice.saveSpaceMember(viewerMember);
  await alice.saveAccountDetails({
    id: 'acc-casa', name: 'Conto Casa', kind: 'bank', description: '', favorite: true, include: true,
    icon: 'house', color: '#8A7DFF', balance: { currency: 'EUR', minorUnits: 50000 }, date: '2026-12-01', manualRate: '',
  });
  await alice.assignAccountSpace('acc-casa', spaceId);
  await alice.saveAccountDetails({
    id: 'acc-alice-private', name: 'Privato Alice', kind: 'bank', description: '', favorite: false, include: true,
    icon: 'wallet', color: '#45D09E', balance: { currency: 'EUR', minorUnits: 100000 }, date: '2026-12-01', manualRate: '',
  });

  const initialSpaceBackup = extractSharedSpaceBackup(await alice.exportBackup(), spaceId);
  assert.equal(initialSpaceBackup.includes('Privato Alice'), false);
  assert.equal(initialSpaceBackup.includes('Conto Casa'), true);

  // Initial push by Alice (rev 1).
  let aliceBase = initialSpaceBackup;
  const initSync = await syncSharedSpace({
    localBackup: await alice.exportBackup(),
    baseSpaceBackup: aliceBase,
    transport,
    spaceKey,
    spaceId,
    member: aliceMember,
    random: randomBytes,
  });
  assert.equal(initSync.revision, 1);
  assert.equal(initSync.pushed, true);
  aliceBase = initSync.nextBaseSpaceBackup;

  // Bob starts with his own private account and joins the shared space.
  const { archive: bob } = await openLedger(t);
  await bob.saveAccountDetails({
    id: 'acc-bob-private', name: 'Privato Bob', kind: 'bank', description: '', favorite: false, include: true,
    icon: 'wallet', color: '#F59E0B', balance: { currency: 'EUR', minorUnits: 80000 }, date: '2026-12-01', manualRate: '',
  });
  const emptySpace = extractSharedSpaceBackup(await bob.exportBackup(), spaceId);
  const bobJoin = await syncSharedSpace({
    localBackup: await bob.exportBackup(),
    baseSpaceBackup: emptySpace,
    transport,
    spaceKey,
    spaceId,
    member: bobMember,
    random: randomBytes,
  });
  await bob.restoreBackup(bobJoin.nextLocalBackup);
  let bobBase = bobJoin.nextBaseSpaceBackup;

  // Both Alice and Bob concurrently record expenses on the SAME shared account ("Conto Casa")
  // plus private expenses on their own personal accounts.
  const aliceCat = await alice.createCategory('Spesa Casa', 'expense');
  await alice.saveMovement({
    id: 'mov-alice-shared', type: 'expense', date: '2026-12-06', accountId: 'acc-casa', categoryId: aliceCat,
    amount: { currency: 'EUR', minorUnits: 4500 }, note: 'Supermercato',
  }, '', 'Spesa Casa');
  await alice.setMovementCreator('mov-alice-shared', 'alice');
  await alice.saveMovement({
    id: 'mov-alice-private', type: 'expense', date: '2026-12-06', accountId: 'acc-alice-private', categoryId: aliceCat,
    amount: { currency: 'EUR', minorUnits: 1200 }, note: 'Caffe privato Alice',
  }, '', 'Spesa Casa');

  const bobCat = await bob.createCategory('Bollette', 'expense');
  await bob.saveMovement({
    id: 'mov-bob-shared', type: 'expense', date: '2026-12-07', accountId: 'acc-casa', categoryId: bobCat,
    amount: { currency: 'EUR', minorUnits: 6000 }, note: 'Luce',
  }, '', 'Bollette');
  await bob.setMovementCreator('mov-bob-shared', 'bob');
  await bob.saveMovement({
    id: 'mov-bob-private', type: 'expense', date: '2026-12-07', accountId: 'acc-bob-private', categoryId: bobCat,
    amount: { currency: 'EUR', minorUnits: 900 }, note: 'Libro privato Bob',
  }, '', 'Bollette');

  // Alice pushes first (rev 2), Bob merges and pushes (rev 3), Alice pulls rev 3.
  const aliceSync1 = await syncSharedSpace({
    localBackup: await alice.exportBackup(), baseSpaceBackup: aliceBase,
    transport, spaceKey, spaceId, member: aliceMember, random: randomBytes,
  });
  await alice.restoreBackup(aliceSync1.nextLocalBackup);
  aliceBase = aliceSync1.nextBaseSpaceBackup;
  assert.equal(aliceSync1.revision, 2);

  const bobSync1 = await syncSharedSpace({
    localBackup: await bob.exportBackup(), baseSpaceBackup: bobBase,
    transport, spaceKey, spaceId, member: bobMember, random: randomBytes,
  });
  await bob.restoreBackup(bobSync1.nextLocalBackup);
  bobBase = bobSync1.nextBaseSpaceBackup;
  assert.equal(bobSync1.revision, 3);

  const aliceSync2 = await syncSharedSpace({
    localBackup: await alice.exportBackup(), baseSpaceBackup: aliceBase,
    transport, spaceKey, spaceId, member: aliceMember, random: randomBytes,
  });
  await alice.restoreBackup(aliceSync2.nextLocalBackup);
  assert.equal(aliceSync2.revision, 3);
  assert.equal(aliceSync2.pushed, false);

  // Both converge on Conto Casa = 500 - 45 - 60 = 395.00 EUR, and private accounts never leaked!
  const aliceSnap = await alice.snapshot();
  const bobSnap = await bob.snapshot();
  assert.equal(aliceSnap.balances.get('acc-casa').minorUnits, 39500);
  assert.equal(bobSnap.balances.get('acc-casa').minorUnits, 39500);
  assert.equal(aliceSnap.accounts.some(a => a.id === 'acc-bob-private'), false);
  assert.equal(bobSnap.accounts.some(a => a.id === 'acc-alice-private'), false);
  assert.equal(aliceSnap.balances.get('acc-alice-private').minorUnits, 98800);
  assert.equal(bobSnap.balances.get('acc-bob-private').minorUnits, 79100);

  // "Chi ha speso cosa" breakdown inside Casa.
  const breakdown = memberSpendingBreakdown(
    aliceSnap.entries.map(e => e.movement), aliceSnap.accounts, aliceSnap.spaceMembers, spaceId,
  );
  assert.deepEqual(breakdown.map(r => [r.memberId, r.spentMinor]), [['bob', 6000], ['alice', 4500]]);

  // Viewer can pull and see 395.00 EUR, but cannot push.
  const { archive: viewer } = await openLedger(t);
  const viewerSync = await syncSharedSpace({
    localBackup: await viewer.exportBackup(),
    baseSpaceBackup: extractSharedSpaceBackup(await viewer.exportBackup(), spaceId),
    transport, spaceKey, spaceId, member: viewerMember, random: randomBytes,
  });
  assert.equal(viewerSync.pushed, false);
  assert.equal(viewerSync.revision, 3);
  assert.equal(parseBackup(viewerSync.nextLocalBackup).accounts.some(a => a.id === 'acc-casa'), true);
});

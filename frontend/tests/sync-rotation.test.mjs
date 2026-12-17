import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';

import { encodeRecoveryKey } from '../src/features/local-ledger/sync-encryption.ts';
import { connectArchive, finishKeyRotation, prepareArchiveProvisioning, prepareKeyRotation } from '../src/features/sync/client.ts';
import { checkBeforeKeyRotation, verifyAfterKeyRotation } from '../src/features/sync/rotation.ts';
import { csvHeader, importFile, openLedger } from './audit-ledger-helpers.mjs';

const randomness = { id: randomUUID, random: randomBytes };

async function setupConnectedArchive(t) {
  const { archive } = await openLedger(t);
  await archive.confirmImport(importFile(csvHeader + '\n03.12.2026,Spesa,Conto demo,Cibo,12.50,EUR,12.50,EUR,,Pranzo'));
  const backup = await archive.exportBackup();
  const provisioned = prepareArchiveProvisioning(backup, randomness);
  let snapshot = { ...provisioned.provisioning, revision: 0 };
  let devices = [
    { id: 'admin-device', createdAt: '2026-12-03T10:00:00Z', revoked: false, canManage: true },
    { id: 'lost-phone', createdAt: '2026-12-04T10:00:00Z', revoked: false, canManage: false },
  ];
  const channel = {
    pull: async () => snapshot,
    push: async () => assert.fail('Unexpected push'),
    devices: async () => ({ currentDeviceId: 'admin-device', devices }),
    rotate: async write => {
      assert.equal(write.expected, snapshot.revision);
      snapshot = { id: snapshot.id, revision: snapshot.revision + 1, envelope: write.envelope, recovery: write.recovery };
      devices = devices.map(device => device.id === 'admin-device' ? device : { ...device, revoked: true });
      return { revision: snapshot.revision };
    },
  };
  const connected = await connectArchive(archive, channel, provisioned.recoveryCode);
  return {
    archive,
    channel,
    archiveId: connected.archiveId,
    key: connected.key,
    recoveryCode: provisioned.recoveryCode,
    setDevices: next => { devices = next; },
    setSnapshot: next => { snapshot = next; },
  };
}

test('pre-rotation check validates admin role, sync alignment and active devices', async t => {
  const { archive, channel, archiveId, key, setDevices } = await setupConnectedArchive(t);

  const ready = await checkBeforeKeyRotation(archive, channel, key, archiveId);
  assert.equal(ready.ready, true);
  assert.equal(ready.isManager, true);
  assert.equal(ready.otherActiveDevices, 1);
  assert.equal(ready.revokedDevices, 0);
  assert.equal(ready.hasPendingLocalChanges, false);
  assert.equal(ready.serverAhead, false);
  assert.equal(ready.hasPendingRotation, false);

  // Non-manager device cannot rotate.
  setDevices([
    { id: 'admin-device', createdAt: '2026-12-03T10:00:00Z', revoked: false, canManage: false },
    { id: 'other-admin', createdAt: '2026-12-04T10:00:00Z', revoked: false, canManage: true },
  ]);
  const nonAdmin = await checkBeforeKeyRotation(archive, channel, key, archiveId);
  assert.equal(nonAdmin.ready, false);
  assert.equal(nonAdmin.isManager, false);

  // Restore admin, then add an unsynced local change.
  setDevices([
    { id: 'admin-device', createdAt: '2026-12-03T10:00:00Z', revoked: false, canManage: true },
    { id: 'lost-phone', createdAt: '2026-12-04T10:00:00Z', revoked: false, canManage: false },
  ]);
  await archive.confirmImport(importFile(csvHeader + '\n04.12.2026,Spesa,Conto demo,Cibo,5.00,EUR,5.00,EUR,,Caffe'));
  const pending = await checkBeforeKeyRotation(archive, channel, key, archiveId);
  assert.equal(pending.ready, false);
  assert.equal(pending.hasPendingLocalChanges, true);
  key.fill(0);
});

test('post-rotation check verifies new recovery key, matching backup and revoked devices', async t => {
  const { archive, channel, archiveId, key, recoveryCode, setDevices } = await setupConnectedArchive(t);

  const prepared = await prepareKeyRotation(archive, channel, key, archiveId, randomness);
  const midCheck = await checkBeforeKeyRotation(archive, channel, key, archiveId);
  assert.equal(midCheck.hasPendingRotation, true);
  assert.equal(midCheck.ready, false);

  let nextKey;
  const revision = await finishKeyRotation(archive, channel.rotate, archiveId, prepared.recoveryCode, async rotatedKey => {
    nextKey = new Uint8Array(rotatedKey);
  });
  assert.equal(revision, 1);

  const verified = await verifyAfterKeyRotation(archive, channel, prepared.recoveryCode, archiveId, revision);
  assert.equal(verified.ok, true);
  assert.equal(verified.keyVerified, true);
  assert.equal(verified.otherActiveDevices, 0);
  assert.equal(verified.revokedDevices, 1);
  assert.equal(verified.revision, 1);

  // The old recovery code fails verification.
  const withOldKey = await verifyAfterKeyRotation(archive, channel, recoveryCode, archiveId, revision);
  assert.equal(withOldKey.ok, false);
  assert.equal(withOldKey.keyVerified, false);

  // A random recovery code also fails verification.
  const withWrongKey = await verifyAfterKeyRotation(archive, channel, encodeRecoveryKey(randomBytes(32)), archiveId, revision);
  assert.equal(withWrongKey.ok, false);
  assert.equal(withWrongKey.keyVerified, false);

  // If another device were still active, post-check flags it.
  setDevices([
    { id: 'admin-device', createdAt: '2026-12-03T10:00:00Z', revoked: false, canManage: true },
    { id: 'still-active', createdAt: '2026-12-04T10:00:00Z', revoked: false, canManage: false },
  ]);
  const unrevoked = await verifyAfterKeyRotation(archive, channel, prepared.recoveryCode, archiveId, revision);
  assert.equal(unrevoked.ok, false);
  assert.equal(unrevoked.keyVerified, true);
  assert.equal(unrevoked.otherActiveDevices, 1);

  key.fill(0);
  nextKey?.fill(0);
});

import assert from 'node:assert/strict';
import { randomBytes, randomUUID, webcrypto } from 'node:crypto';
import test from 'node:test';

import { syncEnvelopeContext } from '../src/domain/ledger/sync-envelope.ts';
import { encodeRecoveryKey, openSyncBytes, recoverSyncKey, sealSyncBytes } from '../src/features/local-ledger/sync-encryption.ts';
import { connectArchive, prepareFamilyProvisioning } from '../src/features/sync/client.ts';
import { ArchiveMergeConflict } from '../src/features/sync/merge.ts';
import { csvHeader, importFile, openLedger } from './audit-ledger-helpers.mjs';

test('sync envelopes authenticate archive and revision and interoperate with Web Crypto', async () => {
  const id = randomUUID();
  const scope = { revision: 3 };
  const key = randomBytes(32);
  const nonce = randomBytes(12);
  const data = Buffer.from('Archivio sintetico');
  const envelope = sealSyncBytes(data, key, nonce, id, scope);
  assert.throws(() => openSyncBytes(envelope, key, id, { revision: 2 }));
  assert.throws(() => openSyncBytes(envelope, key, randomUUID(), scope));
  assert.throws(() => openSyncBytes({ ...envelope, version: 2 }, key, id, scope));

  const browserKey = await webcrypto.subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt', 'encrypt']);
  const aes = { name: 'AES-GCM', iv: nonce, additionalData: Buffer.from(syncEnvelopeContext(id, scope)), tagLength: 128 };
  const opened = await webcrypto.subtle.decrypt(aes, browserKey, Buffer.from(envelope.ciphertext, 'hex'));
  assert.deepEqual(Buffer.from(opened), data);
  const second = { ...aes, iv: randomBytes(12) };
  const encrypted = await webcrypto.subtle.encrypt(second, browserKey, data);
  const webEnvelope = { version: 1, nonce: second.iv.toString('hex'), ciphertext: Buffer.from(encrypted).toString('hex') };
  assert.deepEqual(Buffer.from(openSyncBytes(webEnvelope, key, id, scope)), data);
});

test('the recovery key opens the wrapped archive key and cannot open another archive', () => {
  const id = randomUUID();
  const archiveKey = randomBytes(32);
  const recoveryKey = randomBytes(32);
  const code = encodeRecoveryKey(recoveryKey);
  const wrapped = sealSyncBytes(archiveKey, recoveryKey, randomBytes(12), id, 'recovery');
  assert.deepEqual(Buffer.from(recoverSyncKey(wrapped, code, id)), archiveKey);
  assert.throws(() => recoverSyncKey(wrapped, encodeRecoveryKey(randomBytes(32)), id));
  assert.throws(() => recoverSyncKey(wrapped, code, randomUUID()));
  assert.throws(() => recoverSyncKey({ ...wrapped, nonce: '0'.repeat(24) }, code, id));
});

test('a family claim keeps the identity across retries and binds it to the server and invitation', async t => {
  const { archive } = await openLedger(t);
  const { archive: clean } = await openLedger(t);
  const { archive: otherArchive } = await openLedger(t);
  const { archive: edited } = await openLedger(t);
  const csv = (account, note) => importFile(csvHeader + `\n03.12.2026,Spesa,${account},Cibo,10.00,EUR,10.00,EUR,,${note}`);
  await archive.confirmImport(csv('Conto demo', 'Pane'));
  await otherArchive.confirmImport(csv('Carta demo', 'Libro'));
  const backup = await archive.exportBackup();
  await edited.restoreBackup(backup);
  await edited.confirmImport(csv('Conto demo', 'Libro'));
  const recovery = encodeRecoveryKey(randomBytes(32));
  const invite = randomBytes(32).toString('base64url');
  const origin = 'https://quadra.example.net';
  const first = prepareFamilyProvisioning(backup, origin, invite, recovery, randomBytes);
  const retry = prepareFamilyProvisioning(backup, origin, invite, recovery, randomBytes);
  assert.equal(first.token, retry.token);
  assert.equal(first.provisioning.id, retry.provisioning.id);
  assert.notDeepEqual(first.provisioning.envelope, retry.provisioning.envelope);
  const key = recoverSyncKey(first.provisioning.recovery, recovery, first.provisioning.id);
  assert.equal(new TextDecoder().decode(openSyncBytes(first.provisioning.envelope, key, first.provisioning.id, { revision: 0 })), backup);
  for (const other of [
    prepareFamilyProvisioning(backup, 'https://other.example.net', invite, recovery, randomBytes),
    prepareFamilyProvisioning(backup, origin, randomBytes(32).toString('base64url'), recovery, randomBytes),
  ]) {
    assert.notEqual(other.token, first.token);
    assert.notEqual(other.provisioning.id, first.provisioning.id);
  }

  const remote = { pull: async () => ({ ...first.provisioning, revision: 0 }), push: async () => assert.fail('Unexpected write') };
  const selection = { archiveId: first.provisioning.id };
  await assert.rejects(() => connectArchive(clean, remote, recovery, { archiveId: randomUUID() }), /Unexpected archive/);
  await assert.rejects(() => connectArchive(otherArchive, remote, recovery, selection), ArchiveMergeConflict);
  const connected = await connectArchive(clean, remote, recovery, selection);
  assert.equal(connected.archiveId, first.provisioning.id);
  assert.equal((await clean.snapshot()).entries[0].movement.note, 'Pane');
  const current = await edited.exportBackup();
  await connectArchive(edited, remote, recovery, { ...selection, claimedBackup: backup });
  assert.equal(await edited.exportBackup(), current);
  assert.equal((await edited.syncSnapshot()).checkpoint.base, backup);
});

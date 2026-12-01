import assert from 'node:assert/strict';
import { randomBytes, randomUUID, webcrypto } from 'node:crypto';
import test from 'node:test';

import { syncEnvelopeContext } from '../src/domain/ledger/sync-envelope.ts';
import { encodeRecoveryKey, openSyncBytes, recoverSyncKey, sealSyncBytes } from '../src/features/local-ledger/sync-encryption.ts';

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

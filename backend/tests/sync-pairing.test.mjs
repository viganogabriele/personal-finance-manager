import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { Pool } from 'pg';

import { createSyncServer } from '../src/sync-http.ts';
import { SyncStore } from '../src/sync-store.ts';
import { sampleArchive } from './sync-sample.mjs';

const databaseUrl = process.env.QUADRA_TEST_DATABASE_URL;
const credential = () => randomBytes(32).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('hex');
const envelope = () => ({
  version: 1,
  nonce: randomBytes(12).toString('hex'),
  ciphertext: randomBytes(40).toString('hex'),
});

test('sealed HTTP pairing is single-use, retryable, isolated, expiring, and revocable', { skip: !databaseUrl }, async t => {
  const pool = new Pool({ connectionString: databaseUrl });
  t.after(() => pool.end());
  const store = new SyncStore(pool);
  await store.initialize();
  const archiveId = randomUUID();
  const unrelatedArchiveId = randomUUID();

  const manager = await store.provisionSealedArchive(archiveId, { envelope: envelope(), recovery: envelope() });
  const unrelated = await store.provisionSealedArchive(unrelatedArchiveId, { envelope: envelope(), recovery: envelope() });
  const plain = await store.issueDevice(await store.createArchive(sampleArchive));
  const server = createSyncServer(store, { allowPlaintext: false });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function call(path, { method = 'GET', token, body } = {}) {
    const response = await fetch(base + path, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return [response.status, await response.json()];
  }
  const invite = token => call('/sealed/devices/pairing', { method: 'POST', token });
  const claim = (code, token) => call('/sealed/devices/claim', { method: 'POST', body: { code, token } });
  const devices = token => call('/sealed/devices', { token });
  const revoke = (token, id) => call('/sealed/devices/revoke', { method: 'POST', token, body: { id } });

  assert.deepEqual(await call('/snapshot', { token: plain.token }), [404, { code: 'not_found' }]);
  assert.deepEqual(await invite(plain.token), [409, { code: 'sealed_archive_required' }]);
  assert.deepEqual(await claim('short', 'short'), [400, { code: 'invalid_pairing' }]);
  assert.deepEqual(await invite(undefined), [401, { code: 'invalid_device' }]);

  const [supersededStatus, superseded] = await invite(manager.token);
  assert.equal(supersededStatus, 200);
  const [inviteStatus, invitation] = await invite(manager.token);
  assert.equal(inviteStatus, 200);
  assert.match(invitation.code, /^[A-Za-z0-9_-]{43}$/);
  assert.ok(Date.parse(invitation.expiresAt) > Date.now());
  assert.deepEqual(await claim(superseded.code, credential()), [401, { code: 'invalid_pairing' }]);
  assert.deepEqual(await claim(invitation.code, manager.token), [401, { code: 'invalid_pairing' }]);

  const tokens = [credential(), credential()];
  const results = await Promise.all(tokens.map(token => claim(invitation.code, token)));
  const winner = results.findIndex(([status]) => status === 200);
  assert.equal(results.filter(([status]) => status === 200).length, 1);
  assert.deepEqual(results[1 - winner], [401, { code: 'invalid_pairing' }]);
  const paired = results[winner][1];
  const pairedToken = tokens[winner];
  assert.equal(paired.archiveId, archiveId);
  assert.equal(paired.canManage, false);
  assert.deepEqual(await claim(invitation.code, pairedToken), [200, paired]);
  const stored = await pool.query(
    `SELECT p.code_digest, d.token_digest FROM quadra_sync_pairing p
     JOIN quadra_sync_devices d ON d.id = p.redeemed_device_id WHERE p.redeemed_device_id = $1`,
    [paired.id],
  );
  assert.equal(stored.rows[0].code_digest === digest(invitation.code), true);
  assert.equal(stored.rows[0].token_digest === digest(pairedToken), true);

  const [listStatus, list] = await devices(manager.token);
  assert.equal(listStatus, 200);
  assert.equal(list.currentDeviceId, manager.id);
  assert.deepEqual(list.devices.map(device => device.id).sort(), [manager.id, paired.id].sort());
  assert.ok(list.devices.every(device => typeof device.createdAt === 'string'));
  const [pairedListStatus, pairedList] = await devices(pairedToken);
  assert.equal(pairedListStatus, 200);
  assert.deepEqual(pairedList.devices.map(device => device.id), [paired.id]);
  assert.deepEqual(await invite(pairedToken), [401, { code: 'device_manager_required' }]);
  assert.deepEqual(await revoke(pairedToken, manager.id), [401, { code: 'device_manager_required' }]);
  assert.deepEqual(await revoke(unrelated.token, paired.id), [401, { code: 'invalid_device' }]);
  assert.deepEqual(await revoke(manager.token, manager.id), [409, { code: 'last_device_manager' }]);
  assert.equal((await call('/sealed', { token: pairedToken }))[1].id, archiveId);

  assert.deepEqual(await revoke(manager.token, paired.id), [200, { id: paired.id, revoked: true }]);
  assert.deepEqual(await revoke(manager.token, paired.id), [200, { id: paired.id, revoked: true }]);
  assert.deepEqual(await call('/sealed', { token: pairedToken }), [401, { code: 'invalid_device' }]);
  assert.deepEqual(await claim(invitation.code, pairedToken), [401, { code: 'invalid_pairing' }]);

  const [, expiring] = await invite(manager.token);
  await pool.query(
    `UPDATE quadra_sync_pairing SET expires_at = clock_timestamp() - interval '1 minute' WHERE code_digest = $1`,
    [digest(expiring.code)],
  );
  assert.deepEqual(await claim(expiring.code, credential()), [401, { code: 'invalid_pairing' }]);

  const managerToRevoke = await store.issueSealedManager(archiveId);
  const [, disabledInvitation] = await invite(managerToRevoke.token);
  assert.deepEqual(await revoke(manager.token, managerToRevoke.id), [200, { id: managerToRevoke.id, revoked: true }]);
  assert.deepEqual(await claim(disabledInvitation.code, credential()), [401, { code: 'invalid_pairing' }]);
  const [, selfInvite] = await invite(manager.token);
  const selfToken = credential();
  const [, self] = await claim(selfInvite.code, selfToken);
  assert.deepEqual(await revoke(selfToken, self.id), [200, { id: self.id, revoked: true }]);
  assert.deepEqual(await devices(selfToken), [401, { code: 'invalid_device' }]);
});

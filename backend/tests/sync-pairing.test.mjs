import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { Pool } from 'pg';

import { createSyncServer } from '../src/sync-http.ts';
import { SyncStore } from '../src/sync-store.ts';
import { sampleArchive } from './sync-sample.mjs';

const databaseUrl = process.env.QUADRA_TEST_DATABASE_URL;
const restoreUrl = process.env.QUADRA_TEST_RESTORE_DATABASE_URL;
const credential = () => randomBytes(32).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('hex');
const envelope = () => ({
  version: 1,
  nonce: randomBytes(12).toString('hex'),
  ciphertext: randomBytes(40).toString('hex'),
});

async function setup(t, connectionString = databaseUrl) {
  const pool = new Pool({ connectionString });
  t.after(() => pool.end());
  const store = new SyncStore(pool);
  await store.initialize();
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
  const rotate = (token, body) => call('/sealed/rotate', { method: 'POST', token, body });
  const remove = (token, expected) => call('/sealed/delete', { method: 'POST', token, body: { expected } });
  return { pool, store, base, call, invite, claim, devices, revoke, rotate, remove };
}

test('PostgreSQL backup restores ciphertext, revocations and idempotent write receipts', {
  skip: !databaseUrl || !restoreUrl,
}, async t => {
  const source = await setup(t);
  const destination = new Pool({ connectionString: restoreUrl });
  try {
    const tables = await destination.query("SELECT 1 FROM pg_tables WHERE schemaname = 'public'");
    assert.equal(tables.rowCount, 0, 'The synthetic restore database must be empty');
  } finally {
    await destination.end();
  }

  const archiveId = randomUUID();
  const manager = await source.store.provisionSealedArchive(archiveId, { envelope: envelope(), recovery: envelope() });
  const [, invitation] = await source.invite(manager.token);
  const revokedToken = credential();
  const [pairedStatus] = await source.claim(invitation.code, revokedToken);
  assert.equal(pairedStatus, 200);

  const rotation = { id: 'restore-rotation', expected: 0, envelope: envelope(), recovery: envelope() };
  assert.deepEqual(await source.rotate(manager.token, rotation), [200, { revision: 1, movementId: null }]);
  const write = { id: 'restore-write', expected: 1, envelope: envelope() };
  const push = (api, body) => api.call('/sealed', { method: 'POST', token: manager.token, body });
  const written = [200, { revision: 2, movementId: null }];
  assert.deepEqual(await push(source, write), written);

  const folder = await mkdtemp(join(tmpdir(), 'quadra-postgres-restore-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const container = process.env.QUADRA_TEST_POSTGRES_CONTAINER;
  const backup = container ? `/tmp/${basename(folder)}.dump` : join(folder, 'synthetic.dump');
  const run = promisify(execFile);
  const runPostgres = (command, connectionString, args) => {
    const url = new URL(connectionString);
    if (container) {
      // Use the server's own PostgreSQL utilities. The dump stays inside its temporary container.
      return run('docker', ['exec', container, command, '--username', 'postgres', '--dbname', url.pathname.slice(1),
        ...args]);
    }
    const env = { ...process.env };
    if (url.password || url.searchParams.has('password')) {
      env.PGPASSWORD = url.searchParams.get('password') ?? decodeURIComponent(url.password);
      url.password = '';
      url.searchParams.delete('password');
    }
    return run(command, ['--no-password', '--dbname', url.href, ...args], { env });
  };
  await runPostgres('pg_dump', databaseUrl, ['--format=custom', '--file', backup]);
  await runPostgres('pg_restore', restoreUrl, ['--no-owner', '--no-acl', '--single-transaction', backup]);

  const restored = await setup(t, restoreUrl);
  const pull = () => restored.call('/sealed', { token: manager.token });
  const expected = [200, { id: archiveId, revision: 2, envelope: write.envelope, recovery: rotation.recovery }];
  assert.deepEqual(await pull(), expected);
  assert.deepEqual(await push(restored, write), written);
  assert.deepEqual(await pull(), expected);
  assert.deepEqual(await restored.call('/sealed', { token: revokedToken }), [401, { code: 'invalid_device' }]);
  assert.deepEqual(await restored.claim(invitation.code, revokedToken), [401, { code: 'invalid_pairing' }]);
});

test('family invitations provision an independent sealed archive and revoke only its devices', { skip: !databaseUrl }, async t => {
  const { call, claim, invite, pool, store } = await setup(t);
  const parentId = randomUUID();
  const owner = await store.provisionSealedArchive(parentId, { envelope: envelope(), recovery: envelope() });
  const outsider = await store.provisionSealedArchive(randomUUID(), { envelope: envelope(), recovery: envelope() });
  const family = (token, operation = '', body) => call('/sealed/family' + operation,
    { token, method: body === undefined ? 'GET' : 'POST', body });
  const createInvite = async label => {
    const [status, item] = await family(owner.token, '/invite', { label });
    assert.equal(status, 200);
    return item.code;
  };
  const cancelled = await createInvite('Invito annullato');
  const expired = await createInvite('Invito scaduto');
  const code = await createInvite('Familiare demo');
  const [, listing] = await family(owner.token);
  const id = listing.members.find(item => item.label === 'Familiare demo').id;
  const cancelledId = listing.members.find(item => item.label === 'Invito annullato').id;
  const expiredId = listing.members.find(item => item.label === 'Invito scaduto').id;
  await pool.query("UPDATE quadra_sync_family_invites SET expires_at = now() - interval '1 minute' WHERE id = $1", [expiredId]);
  assert.equal((await family(owner.token, '/revoke', { id: cancelledId }))[0], 200);
  assert.equal((await family(outsider.token, '/revoke', { id }))[0], 401);
  const pendingToken = credential();
  const pending = { id: randomUUID(), token: pendingToken, envelope: envelope(), recovery: envelope() };
  for (const invalid of [cancelled, expired, owner.token]) {
    assert.equal((await family(invalid, '/claim', pending))[0], 401);
  }
  const rival = { ...pending, id: randomUUID(), token: credential() };
  const claims = await Promise.all([pending, rival].map(input => family(code, '/claim', input)));
  assert.deepEqual(claims.map(([status]) => status).sort(), [200, 401]);
  const winner = claims[0][0] === 200 ? pending : rival;
  const [memberStatus, memberArchive] = await call('/sealed', { token: winner.token });
  assert.equal(memberStatus, 200);
  assert.deepEqual(memberArchive, { id: winner.id, revision: 0, envelope: winner.envelope, recovery: winner.recovery });
  assert.equal((await call('/sealed', { token: owner.token }))[1].id, parentId);
  assert.equal((await family(code, '/claim', pending))[0], 401);
  const [, deviceInvite] = await invite(winner.token);
  const second = credential();
  assert.equal((await claim(deviceInvite.code, second))[0], 200);
  assert.equal((await family(second, '/invite', { label: 'Senza permesso' }))[0], 401);
  const [, active] = await family(owner.token);
  assert.equal(active.members.find(item => item.id === id).status, 'active');
  const removeOwner = () => call('/sealed/delete', { token: owner.token, method: 'POST', body: { expected: 0 } });
  assert.deepEqual(await removeOwner(), [409, { code: 'family_members_active' }]);
  assert.equal((await family(owner.token, '/revoke', { id }))[0], 200);
  for (const token of [winner.token, second]) {
    assert.equal((await call('/sealed', { token }))[0], 401);
  }
  assert.equal((await call('/sealed', { token: owner.token }))[0], 200);
  assert.equal((await claim(deviceInvite.code, second))[0], 401);
  assert.deepEqual(await removeOwner(), [200, { deleted: true }]);
});

test('sealed HTTP pairing is single-use, retryable, isolated, expiring, and revocable', { skip: !databaseUrl }, async t => {
  const { pool, store, call, invite, claim, devices, revoke } = await setup(t);
  const archiveId = randomUUID();
  const unrelatedArchiveId = randomUUID();
  const manager = await store.provisionSealedArchive(archiveId, { envelope: envelope(), recovery: envelope() });
  const unrelated = await store.provisionSealedArchive(unrelatedArchiveId, { envelope: envelope(), recovery: envelope() });
  const plain = await store.issueDevice(await store.createArchive(sampleArchive));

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

test('key rotation atomically replaces sealed state, revokes peer tokens and invalidates invitations', { skip: !databaseUrl }, async t => {
  const { pool, store, call, invite, claim, devices, rotate } = await setup(t);
  const archiveId = randomUUID();
  const original = { envelope: envelope(), recovery: envelope() };
  const manager = await store.provisionSealedArchive(archiveId, original);
  const secondManager = await store.issueSealedManager(archiveId);
  const unrelatedId = randomUUID();
  const unrelated = await store.provisionSealedArchive(unrelatedId, { envelope: envelope(), recovery: envelope() });
  const [, used] = await invite(manager.token);
  const [, pending] = await invite(manager.token);
  assert.deepEqual(await claim(used.code, credential()), [401, { code: 'invalid_pairing' }]);
  const pairedToken = credential();
  const [pairedStatus, paired] = await claim(pending.code, pairedToken);
  assert.equal(pairedStatus, 200);
  const [, fresh] = await invite(manager.token);
  const [, otherManagerInvite] = await invite(secondManager.token);
  const [, unrelatedInvite] = await invite(unrelated.token);
  const previous = { id: 'key-rotation', expected: 0 };
  const replacement = { ...previous, envelope: envelope(), recovery: envelope() };
  assert.deepEqual(await rotate(pairedToken, replacement), [401, { code: 'device_manager_required' }]);
  assert.deepEqual(await rotate(manager.token, { ...replacement, expected: 1 }), [409, { code: 'archive_changed' }]);
  assert.deepEqual(await rotate(manager.token, { ...replacement, recovery: original.recovery }), [409, { code: 'rotation_payload_unchanged' }]);
  assert.deepEqual(await call('/sealed', { token: pairedToken }), [200, { id: archiveId, revision: 0, ...original }]);

  const candidates = [replacement, { ...replacement, id: 'concurrent-rotation', envelope: envelope(), recovery: envelope() }];
  const results = await Promise.all(candidates.map(body => rotate(manager.token, body)));
  const winner = results.findIndex(([status]) => status === 200);
  const receipt = [200, { revision: 1, movementId: null }];
  assert.equal(results.filter(([status]) => status === 200).length, 1);
  assert.deepEqual(results[winner], receipt);
  assert.deepEqual(results[1 - winner], [409, { code: 'archive_changed' }]);
  const accepted = candidates[winner];
  assert.deepEqual(await rotate(manager.token, accepted), receipt);
  assert.deepEqual(await rotate(manager.token, { ...accepted, recovery: envelope() }), [409, { code: 'operation_id_reused' }]);
  assert.deepEqual(await call('/sealed', { token: manager.token, method: 'POST', body: { id: accepted.id, expected: 0, envelope: accepted.envelope } }),
    [409, { code: 'operation_id_reused' }]);
  assert.deepEqual(await call('/sealed', { token: manager.token }), [200, {
    id: archiveId, revision: 1, envelope: accepted.envelope, recovery: accepted.recovery,
  }]);

  const [, list] = await devices(manager.token);
  assert.deepEqual(list.devices.filter(device => !device.revoked).map(device => device.id), [manager.id]);
  assert.deepEqual(list.devices.filter(device => device.revoked).map(device => device.id).sort(), [secondManager.id, paired.id].sort());
  for (const token of [pairedToken, secondManager.token]) {
    assert.deepEqual(await call('/sealed', { token }), [401, { code: 'invalid_device' }]);
    assert.deepEqual(await rotate(token, accepted), [401, { code: 'invalid_device' }]);
  }
  assert.deepEqual(await claim(pending.code, pairedToken), [401, { code: 'invalid_pairing' }]);
  for (const invitation of [fresh, otherManagerInvite]) {
    assert.deepEqual(await claim(invitation.code, credential()), [401, { code: 'invalid_pairing' }]);
  }
  const invitations = await pool.query('SELECT 1 FROM quadra_sync_pairing WHERE archive_id = $1', [archiveId]);
  assert.equal(invitations.rowCount, 0);
  assert.equal((await claim(unrelatedInvite.code, credential()))[1].archiveId, unrelatedId);
  const [, newInvitation] = await invite(manager.token);
  const newToken = credential();
  assert.equal((await claim(newInvitation.code, newToken))[0], 200);
  assert.equal((await call('/sealed', { token: newToken }))[1].revision, 1);
});

test('only the current manager can delete a sealed archive and all its server records', { skip: !databaseUrl }, async t => {
  const { pool, store, call, invite, claim, devices, remove } = await setup(t);
  const archiveId = randomUUID();
  const manager = await store.provisionSealedArchive(archiveId, { envelope: envelope(), recovery: envelope() });
  const otherId = randomUUID();
  const other = await store.provisionSealedArchive(otherId, { envelope: envelope(), recovery: envelope() });
  const plain = await store.issueDevice(await store.createArchive(sampleArchive));
  const [, usedInvite] = await invite(manager.token);
  const pairedToken = credential();
  const [pairedStatus, paired] = await claim(usedInvite.code, pairedToken);
  assert.equal(pairedStatus, 200);
  const [, pendingInvite] = await invite(manager.token);
  const [, otherInvite] = await invite(other.token);
  const write = (token, id, expected) => call('/sealed', { method: 'POST', token, body: { id, expected, envelope: envelope() } });
  assert.equal((await write(manager.token, 'first-operation', 0))[0], 200);
  assert.equal((await write(pairedToken, 'peer-operation', 1))[0], 200);
  assert.equal((await write(other.token, 'first-operation', 0))[0], 200);

  assert.deepEqual(await remove(undefined, 2), [401, { code: 'invalid_device' }]);
  assert.deepEqual(await remove(plain.token, 0), [409, { code: 'sealed_archive_required' }]);
  assert.deepEqual(await remove(manager.token, '2'), [400, { code: 'invalid_revision' }]);
  assert.deepEqual(await remove(pairedToken, 2), [401, { code: 'device_manager_required' }]);
  assert.deepEqual(await remove(manager.token, 1), [409, { code: 'archive_changed' }]);
  assert.deepEqual(await call('/sealed/delete', { method: 'POST', token: other.token, body: { expected: 1, archiveId } }),
    [400, { code: 'invalid_operation' }]);
  assert.equal((await call('/sealed', { token: manager.token }))[1].revision, 2);
  assert.equal((await devices(manager.token))[1].devices.length, 2);

  const [written, removed] = await Promise.all([write(pairedToken, 'racing-operation', 2), remove(manager.token, 2)]);
  if (removed[0] === 200) {
    assert.deepEqual(removed, [200, { deleted: true }]);
    assert.deepEqual(written, [401, { code: 'invalid_device' }]);
  } else {
    assert.deepEqual(removed, [409, { code: 'archive_changed' }]);
    assert.equal(written[0], 200);
    assert.deepEqual(await remove(manager.token, 3), [200, { deleted: true }]);
  }
  assert.deepEqual(await remove(manager.token, 2), [401, { code: 'invalid_device' }]);
  assert.deepEqual(await call('/sealed', { token: pairedToken }), [401, { code: 'invalid_device' }]);
  assert.deepEqual(await claim(usedInvite.code, pairedToken), [401, { code: 'invalid_pairing' }]);
  assert.deepEqual(await claim(pendingInvite.code, credential()), [401, { code: 'invalid_pairing' }]);

  const residual = await pool.query(
    `SELECT
      EXISTS (SELECT 1 FROM quadra_sync_archives WHERE id = $1) AS archive,
      EXISTS (SELECT 1 FROM quadra_sync_devices WHERE archive_id = $1) AS devices,
      EXISTS (SELECT 1 FROM quadra_sync_pairing WHERE archive_id = $1) AS pairing,
      EXISTS (SELECT 1 FROM quadra_sync_operations WHERE device_id = ANY($2::uuid[])) AS operations`,
    [archiveId, [manager.id, paired.id]],
  );
  assert.deepEqual(residual.rows[0], { archive: false, devices: false, pairing: false, operations: false });
  const [otherStatus, otherState] = await call('/sealed', { token: other.token });
  assert.equal(otherStatus, 200);
  assert.equal(otherState.id, otherId);
  assert.equal(otherState.revision, 1);
  assert.equal((await claim(otherInvite.code, credential()))[1].archiveId, otherId);
  assert.equal((await pool.query('SELECT 1 FROM quadra_sync_operations WHERE device_id = $1', [other.id])).rowCount, 1);
});

test('an unknown or revoked token is refused before the server reads the request body', { skip: !databaseUrl }, async t => {
  const { store, base, revoke, invite, claim } = await setup(t);
  const manager = await store.provisionSealedArchive(randomUUID(), { envelope: envelope(), recovery: envelope() });
  // A body that is not JSON: reading it would answer 400, refusing the token first answers 401.
  const raw = token => fetch(`${base}/sealed`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: 'not json' })
    .then(async response => [response.status, await response.json()]);
  assert.deepEqual(await raw(credential()), [401, { code: 'invalid_device' }]);
  assert.deepEqual(await raw(manager.token), [400, { code: 'invalid_operation' }]);
  const [, pairing] = await invite(manager.token);
  const pairedToken = credential();
  const [, paired] = await claim(pairing.code, pairedToken);
  assert.deepEqual(await revoke(manager.token, paired.id), [200, { id: paired.id, revoked: true }]);
  assert.deepEqual(await raw(pairedToken), [401, { code: 'invalid_device' }]);
});

test('Audit #16, #35: pending family invites are capped and owner-link rejects personal token reuse', { skip: !databaseUrl }, async t => {
  const { store, call } = await setup(t);
  const manager = await store.provisionSealedArchive(randomUUID(), { envelope: envelope(), recovery: envelope() });

  // Owner-link must reject reusing the personal deviceToken as the space owner token.
  assert.deepEqual(
    await call('/sealed/spaces/owner-link', { method: 'POST', token: manager.token, body: { spaceId: randomUUID(), token: manager.token } }),
    [400, { code: 'invalid_space_credential' }],
  );

  // Pending family invites are capped at 20.
  for (let i = 0; i < 20; i++) {
    const [status] = await call('/sealed/family/invite', { method: 'POST', token: manager.token, body: { label: `Membro ${i}` } });
    assert.equal(status, 200);
  }
  const [cappedStatus, cappedBody] = await call('/sealed/family/invite', { method: 'POST', token: manager.token, body: { label: 'Extra' } });
  assert.equal(cappedStatus, 429);
  assert.deepEqual(cappedBody, { code: 'too_many_invites' });
});

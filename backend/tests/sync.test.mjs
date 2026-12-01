import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Pool } from 'pg';

import { calculateBalances } from '../../frontend/src/domain/ledger/ledger.ts';
import { PrototypeOutbox } from '../src/prototype-outbox.ts';
import { execute } from '../../frontend/src/domain/ledger/sync-contract.ts';
import { createSyncServer } from '../src/sync-http.ts';
import { SyncStore } from '../src/sync-store.ts';
import { expense, sampleArchive, transfer } from './sync-sample.mjs';

const balances = state => Object.fromEntries([...calculateBalances(
  state.accounts, state.movements.flatMap(row => row.movement ? [row.movement] : []),
)].map(([key, money]) => [key, money.minorUnits]));

test('contract validates amounts and catches a concurrent change across both transfer legs', () => {
  const operation = { kind: 'put-movement', expected: 0, movement: transfer() };
  const accepted = execute(sampleArchive, 0, operation);
  assert.deepEqual(balances(accepted.state), { cash: -1000, foreign: 1200 });
  assert.throws(() => execute(accepted.state, 1, { ...operation, movement: transfer(2000, 2500) }), /movement_changed/);
  assert.throws(() => execute(sampleArchive, 0, { ...operation, movement: transfer(-200, 500) }), /positive amounts/);
  assert.deepEqual(balances(sampleArchive), { cash: 0, foreign: 0 });
});

test('contract rejects stale deletion and conflicting draft values', () => {
  const a = execute(sampleArchive, 0, { kind: 'confirm-draft', draftId: 'draft', movement: expense('first') });
  const replay = execute(a.state, 1, { kind: 'confirm-draft', draftId: 'draft', movement: expense('second') });
  assert.deepEqual(replay, { state: a.state, changed: false, movementId: 'first' });
  assert.throws(() => execute(a.state, 1, { kind: 'confirm-draft', draftId: 'draft', movement: expense('second', 2500) }),
    /draft_already_confirmed/);
  assert.throws(() => execute(a.state, 1, { kind: 'delete-movement', expected: 0, movementId: 'first' }), /movement_changed/);
});

test('capture keeps one stable draft per source event, including after confirmation', () => {
  const { movementId: _movementId, ...capture } = sampleArchive.drafts[0];
  const result = execute({ ...sampleArchive, drafts: [] }, 0, { kind: 'capture-draft', draft: capture });
  assert.deepEqual(result.state.drafts, sampleArchive.drafts);
  const confirmed = execute(result.state, 1, { kind: 'confirm-draft', draftId: capture.id, movement: expense('posted') });
  assert.deepEqual(execute(confirmed.state, 2, { kind: 'capture-draft', draft: capture }),
    { state: confirmed.state, changed: false, movementId: 'posted' });
  assert.throws(() => execute(result.state, 1, { kind: 'capture-draft', draft: { ...capture, id: 'alternate' } }), /draft_capture_differs/);
});

const databaseUrl = process.env.QUADRA_TEST_DATABASE_URL;
test('Postgres and two durable offline queues reconcile retries, transfer races, restore and revocation', { skip: !databaseUrl }, async t => {
  const pool = new Pool({ connectionString: databaseUrl });
  t.after(() => pool.end());
  const store = new SyncStore(pool);
  await store.initialize();
  const archive = await store.createArchive(sampleArchive);
  const a = await store.issueDevice(archive);
  const b = await store.issueDevice(archive);
  const unrelated = await store.issueDevice(await store.createArchive({ ...sampleArchive, accounts: [], drafts: [] }));
  const server = createSyncServer(store);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}`;
  const call = (path, device, operation) => fetch(url + path, {
    method: operation ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${device.token}`, 'content-type': 'application/json' },
    body: operation ? JSON.stringify(operation) : undefined,
  });
  const pull = async device => {
    const response = await call('/snapshot', device);
    assert.equal(response.status, 200);
    return response.json();
  };
  assert.deepEqual(await pull(a), await pull(b));
  const folder = await mkdtemp(join(tmpdir(), 'quadra-queues-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const queuePath = join(folder, 'first.db');
  const secondPath = join(folder, 'second.db');
  let first = new PrototypeOutbox(queuePath);
  let second = new PrototypeOutbox(secondPath);
  first.enqueue({ id: 'a1', command: { kind: 'confirm-draft', draftId: 'draft', movement: expense('client-a') } });
  second.enqueue({ id: 'b1', command: { kind: 'confirm-draft', draftId: 'draft', movement: expense('client-b') } });
  first.close();
  second.close();
  first = new PrototypeOutbox(queuePath);
  second = new PrototypeOutbox(secondPath);
  t.after(() => { first.close(); second.close(); });
  const [opA] = first.pending();
  const [opB] = second.pending();
  await Promise.all([
    assert.rejects(first.send(opA, url, a.token, () => { throw new Error('simulated lost acknowledgement'); }), /lost acknowledgement/),
    second.send(opB, url, b.token),
  ]);
  assert.equal(first.pending().length, 1);
  first.close();
  first = new PrototypeOutbox(queuePath);
  const receipt = await first.send(first.pending()[0], url, a.token);
  assert.equal(first.pending().length, 0);
  assert.equal(second.pending().length, 0);
  const recovered = await pull(a);
  assert.equal(recovered.revision, 1);
  assert.equal(recovered.state.drafts[0].movementId, receipt.movementId);
  assert.deepEqual(balances(recovered.state), { cash: -2400, foreign: 0 });

  const baseTransfer = { id: 'a2', command: { kind: 'put-movement', expected: 0, movement: transfer() } };
  assert.equal((await call('/operations', a, baseTransfer)).status, 200);
  const [left, right] = await Promise.all([
    call('/operations', a, { id: 'a3', command: { kind: 'put-movement', expected: 1, movement: transfer(1800, 2000) } }),
    call('/operations', b, { id: 'b2', command: { kind: 'delete-movement', expected: 1, movementId: 'transfer' } }),
  ]);
  assert.deepEqual([left.status, right.status].sort(), [200, 409]);
  const canonical = await pull(a);
  assert.deepEqual(await pull(b), canonical);
  assert.deepEqual(balances(canonical.state), left.ok ? { cash: -4200, foreign: 2000 } : { cash: -2400, foreign: 0 });
  assert.deepEqual((await pull(unrelated)).state.accounts, []);
  assert.equal((await call('/operations', unrelated, baseTransfer)).status, 400);

  const invalid = { id: 'a4', command: { kind: 'put-movement', expected: 0, movement: { ...transfer(), id: 'invalid', toAccountId: 'absent' } } };
  assert.equal((await call('/operations', a, invalid)).status, 400);
  assert.deepEqual(await pull(a), canonical);
  assert.equal((await call('/operations', a, { ...baseTransfer, command: { ...baseTransfer.command, movement: transfer(20, 25) } })).status, 409);
  await store.revokeDevice(archive, a.id);
  assert.equal((await call('/snapshot', a)).status, 401);
  assert.equal((await call('/operations', a, baseTransfer)).status, 401);
  const replacement = await store.issueDevice(archive);
  assert.deepEqual(await pull(replacement), canonical);
  assert.deepEqual(await new SyncStore(pool).pull(b.token), canonical);
});

test('sealed Postgres archive converges on the client and recovers with a separate recovery key', { skip: !databaseUrl }, async t => {
  const { randomBytes, randomUUID } = await import('node:crypto');
  const { encodeRecoveryKey, openSyncSnapshot, prepareSealedWrite, recoverSyncKey, sealSyncBytes } =
    await import('../../frontend/src/features/local-ledger/sync-encryption.ts');
  const pool = new Pool({ connectionString: databaseUrl });
  t.after(() => pool.end());
  const store = new SyncStore(pool);
  await store.initialize();
  const id = randomUUID();
  const archiveKey = randomBytes(32);
  const recoveryKey = randomBytes(32);
  const recoveryCode = encodeRecoveryKey(recoveryKey);
  const initial = {
    envelope: sealSyncBytes(Buffer.from(JSON.stringify(sampleArchive)), archiveKey, randomBytes(12), id, { revision: 0 }),
    recovery: sealSyncBytes(archiveKey, recoveryKey, randomBytes(12), id, 'recovery'),
  };
  await store.createSealedArchive(id, initial);
  const a = await store.issueDevice(id);
  const b = await store.issueDevice(id);
  const unrelated = await store.issueDevice(await store.createArchive(sampleArchive));
  const server = createSyncServer(store);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = `http://127.0.0.1:${server.address().port}`;
  const call = (path, device, operation) => fetch(url + path, {
    method: operation ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${device.token}`, 'content-type': 'application/json' },
    body: operation ? JSON.stringify(operation) : undefined,
  });
  const firstView = await (await call('/sealed', a)).json();
  const secondView = await (await call('/sealed', b)).json();
  assert.deepEqual(firstView, secondView);
  const commandA = { kind: 'confirm-draft', draftId: 'draft', movement: expense('first') };
  const commandB = { kind: 'confirm-draft', draftId: 'draft', movement: expense('second') };
  const prepare = (view, operation, command, floor) => prepareSealedWrite(view, operation, command, archiveKey, randomBytes(12), floor);
  const firstWrite = prepare(firstView, 'a', commandA, 0).write;
  const secondWrite = prepare(secondView, 'b', commandB, 0).write;
  const queueFolder = await mkdtemp(join(tmpdir(), 'quadra-sealed-queue-'));
  const queuePath = join(queueFolder, 'client.db');
  let queue = new PrototypeOutbox(queuePath);
  const secondQueue = new PrototypeOutbox(join(queueFolder, 'second-client.db'));
  t.after(async () => { queue.close(); secondQueue.close(); await rm(queueFolder, { recursive: true, force: true }); });
  queue.enqueue({ id: 'command-a', command: commandA });
  queue.saveSealedAttempt('command-a', firstWrite);
  secondQueue.enqueue({ id: 'command-b', command: commandB });
  secondQueue.saveSealedAttempt('command-b', secondWrite);
  const firstReceipt = await (await call('/sealed', a, queue.sealedAttempt('command-a'))).json();
  assert.equal(firstReceipt.revision, 1);
  queue.close();
  queue = new PrototypeOutbox(queuePath);
  assert.equal((await call('/sealed', b, secondQueue.sealedAttempt('command-b'))).status, 409);
  secondQueue.clearSealedAttempt('command-b');
  assert.deepEqual(await (await call('/sealed', a, queue.sealedAttempt('command-a'))).json(), firstReceipt);
  queue.acknowledge('command-a');
  assert.equal(queue.sealedAttempt('command-a'), null);
  const merged = await (await call('/sealed', b)).json();
  assert.deepEqual(prepare(merged, 'b-rebased', commandB, 1), { write: null, movementId: 'first' });
  secondQueue.acknowledge('command-b');
  assert.equal(secondQueue.pending().length, 0);
  assert.throws(() => prepare(merged, 'b-wrong', { ...commandB, movement: expense('second', 2500) }, 1), /draft_already_confirmed/);
  const transferWrite = prepare(merged, 'transfer', { kind: 'put-movement', expected: 0, movement: transfer() }, 1).write;
  assert.equal((await (await call('/sealed', b, transferWrite)).json()).revision, 2);

  const replacement = await store.issueDevice(id);
  const restored = await (await call('/sealed', replacement)).json();
  const restoredKey = recoverSyncKey(restored.recovery, recoveryCode, id);
  assert.deepEqual(balances(openSyncSnapshot(restored, restoredKey, 2)), { cash: -3400, foreign: 1200 });
  assert.throws(() => recoverSyncKey(restored.recovery, encodeRecoveryKey(randomBytes(32)), id));
  assert.throws(() => openSyncSnapshot({ ...restored, revision: 3 }, restoredKey, 2));
  assert.throws(() => openSyncSnapshot({ ...restored, id: randomUUID() }, restoredKey, 2));
  assert.throws(() => openSyncSnapshot(firstView, restoredKey, 2), /previous archive revision/);
  const leaked = await pool.query(`
    SELECT state::text AS state,
      (SELECT jsonb_agg(o.command)::text FROM quadra_sync_operations o JOIN quadra_sync_devices d ON d.id = o.device_id
        WHERE d.archive_id = $1) AS operations
    FROM quadra_sync_archives WHERE id = $1
  `, [id]);
  assert.deepEqual(Object.keys(JSON.parse(leaked.rows[0].state)).sort(), ['envelope', 'recovery']);
  for (const value of ['Esercente di prova', 'shopping', 'foreign', archiveKey.toString('hex'), recoveryKey.toString('hex'), recoveryCode]) {
    assert.equal(leaked.rows[0].state.includes(value), false);
    assert.equal(leaked.rows[0].operations.includes(value), false);
  }
  assert.equal((await call('/snapshot', a)).status, 409);
  assert.equal((await call('/sealed', unrelated)).status, 409);
  await store.revokeDevice(id, a.id);
  assert.equal((await call('/sealed', a)).status, 401);
  assert.equal((await call('/sealed', a, firstWrite)).status, 401);
});

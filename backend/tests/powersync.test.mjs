import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { PowerSyncDatabase, Schema, Table, column } from '@powersync/node';
import { Pool } from 'pg';

import { createSyncServer } from '../src/sync-http.ts';
import { SyncStore } from '../src/sync-store.ts';
import { expense, sampleArchive, transfer } from './sync-sample.mjs';

const databaseUrl = process.env.QUADRA_TEST_DATABASE_URL;
const sourceUrl = process.env.QUADRA_POWERSYNC_SOURCE_URL;
const storageUrl = process.env.QUADRA_POWERSYNC_STORAGE_URL;
const docker = promisify(execFile);

async function eventually(check) {
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    const result = await check();
    if (result) return result;
    await delay(50);
  }
  throw new Error('PowerSync check exceeded 15 seconds');
}

test('PowerSync streams isolated archives and uploads durable commands through the shared write contract',
  { skip: !(databaseUrl && sourceUrl && storageUrl), timeout: 90000 }, async t => {
  const pool = new Pool({ connectionString: databaseUrl });
  t.after(() => pool.end());
  const store = new SyncStore(pool);
  await store.initialize();
  const publication = await pool.query("SELECT 1 FROM pg_publication WHERE pubname = 'powersync'");
  if (!publication.rowCount) await pool.query('CREATE PUBLICATION powersync FOR TABLE quadra_sync_archives');
  const archive = await store.createArchive(sampleArchive);
  const other = await store.createArchive({ ...sampleArchive, accounts: [], drafts: [] });
  const a = await store.issueDevice(archive);
  const b = await store.issueDevice(archive);
  const c = await store.issueDevice(other);

  const keys = generateKeyPairSync('ed25519');
  const kid = 'quadra-prototype';
  const audience = 'quadra-demo';
  const json64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  function token(archiveId) {
    const now = Math.floor(Date.now() / 1000);
    const payload = `${json64({ alg: 'EdDSA', kid })}.${json64({ aud: audience, sub: archiveId, iat: now, exp: now + 90 })}`;
    return `${payload}.${sign(null, Buffer.from(payload), keys.privateKey).toString('base64url')}`;
  }
  const portReservation = createServer().listen(0, '127.0.0.1');
  await once(portReservation, 'listening');
  const port = portReservation.address().port;
  await new Promise(resolve => portReservation.close(resolve));
  const folder = await mkdtemp(join(tmpdir(), 'quadra-powersync-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const config = {
    replication: { connections: [{ type: 'postgresql', uri: sourceUrl, sslmode: 'disable' }] },
    storage: { type: 'postgresql', uri: storageUrl, sslmode: 'disable' },
    port,
    sync_config: { content: 'config:\n  edition: 3\nstreams:\n  quadra:\n    auto_subscribe: true\n    query: SELECT * FROM quadra_sync_archives WHERE id = auth.user_id()\n' },
    client_auth: { audience: [audience], jwks: { keys: [{ ...keys.publicKey.export({ format: 'jwk' }), alg: 'EdDSA', kid }] } },
    telemetry: { disable_telemetry_sharing: true },
  };
  const path = join(folder, 'service.json');
  await writeFile(path, JSON.stringify(config), { mode: 0o600 });
  const container = 'quadra-powersync-' + randomUUID();
  await docker('docker', [
    'run', '--detach', '--name', container, '--network', 'host', '--user', `${process.getuid()}:${process.getgid()}`,
    '--mount', `type=bind,source=${path},destination=/quadra-service.json,readonly`,
    'journeyapps/powersync-service:1.29.1', 'start', '--config-path', '/quadra-service.json',
  ]);
  t.after(() => docker('docker', ['rm', '-f', container]).catch(() => {}));
  const endpoint = `http://127.0.0.1:${port}`;
  try {
    await eventually(async () => {
      try { return (await fetch(endpoint + '/probes/liveness', { signal: AbortSignal.timeout(600) })).ok; }
      catch { return false; }
    });
  } catch (error) {
    const { stdout, stderr } = await docker('docker', ['logs', '--tail', '10', container]);
    const redact = value => value.replace(/postgresql:\/\/[^\s"]+/g, 'postgresql://[test configuration]');
    throw new Error(redact(stdout + stderr), { cause: error });
  }
  const server = createSyncServer(store);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const uploadUrl = `http://127.0.0.1:${server.address().port}/operations`;

  const schema = new Schema({
    quadra_sync_archives: new Table({ revision: column.integer, state: column.text }),
    quadra_commands: new Table({ command: column.text }),
  });
  const db = name => new PowerSyncDatabase({ schema, database: { dbFilename: name + '.db', dbLocation: folder, implementation: { type: 'node:sqlite' } } });
  const allClients = new Set();
  const open = async name => {
    const client = db(name);
    allClients.add(client);
    await client.init();
    return client;
  };
  const close = async client => { await client.close(); allClients.delete(client); };
  t.after(async () => { await Promise.all([...allClients].map(close)); });
  const enqueue = (client, id, command) => client.execute('INSERT INTO quadra_commands (id, command) VALUES (?, ?)', [id, JSON.stringify(command)]);
  let first = await open('first');
  let second = await open('second');
  await enqueue(first, 'a', { kind: 'confirm-draft', draftId: 'draft', movement: expense('from-a') });
  await enqueue(second, 'b', { kind: 'confirm-draft', draftId: 'draft', movement: expense('from-b') });
  await Promise.all([close(first), close(second)]);
  first = await open('first');
  second = await open('second');
  const isolated = await open('isolated');
  assert.equal((await first.getNextCrudTransaction()).crud.length, 1);
  assert.equal((await second.getNextCrudTransaction()).crud.length, 1);

  const receipts = new Map();
  async function credentials(archiveId, device) {
    await store.pull(device.token);
    return { endpoint, token: token(archiveId) };
  }
  function connect(client, archiveId, device) {
    return client.connect({
      fetchCredentials: () => credentials(archiveId, device),
      async uploadData(db) {
        const transaction = await db.getNextCrudTransaction();
        if (!transaction) return;
        for (const row of transaction.crud) {
          const response = await fetch(uploadUrl, {
            method: 'POST',
            headers: { authorization: `Bearer ${device.token}`, 'content-type': 'application/json' },
            body: JSON.stringify({ id: row.id, command: JSON.parse(row.opData.command) }),
          });
          assert.equal(response.status, 200);
          receipts.set(row.id, await response.json());
        }
        await transaction.complete();
      },
    });
  }
  await Promise.all([connect(first, archive, a), connect(second, archive, b), connect(isolated, other, c)]);
  await Promise.all([first, second, isolated].map(client => client.waitForFirstSync(AbortSignal.timeout(18000))));
  await eventually(() => receipts.size === 2);
  assert.equal(receipts.get('a').movementId, receipts.get('b').movementId);
  await enqueue(first, 'transfer', { kind: 'put-movement', expected: 0, movement: transfer() });
  const row = async client => {
    const data = await client.getAll('SELECT * FROM quadra_sync_archives');
    assert.equal(data.length, 1);
    return data[0];
  };
  const updated = await eventually(async () => {
    const [left, right] = await Promise.all([row(first), row(second)]);
    return left.revision === 2 && right.revision === 2 ? [left, right] : undefined;
  });
  assert.deepEqual(updated[0], updated[1]);
  const state = JSON.parse(updated[0].state);
  assert.equal(state.drafts.filter(item => item.movementId).length, 1);
  assert.deepEqual(state.movements.find(item => item.id === 'transfer').movement, transfer());
  const unrelated = await row(isolated);
  assert.equal(unrelated.id, other);
  assert.deepEqual(JSON.parse(unrelated.state).movements, []);

  const replacement = await open('replacement');
  await connect(replacement, archive, await store.issueDevice(archive));
  await replacement.waitForFirstSync(AbortSignal.timeout(18000));
  assert.deepEqual(await row(replacement), updated[0]);
  await store.revokeDevice(archive, a.id);
  await assert.rejects(credentials(archive, a), /invalid_device/);
  const refused = await fetch(uploadUrl, {
    method: 'POST', headers: { authorization: `Bearer ${a.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'revoked', command: { kind: 'delete-movement', expected: 1, movementId: 'transfer' } }),
  });
  assert.equal(refused.status, 401);
  await Promise.all([...allClients].map(close));
});

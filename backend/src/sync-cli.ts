import { once } from 'node:events';
import { Pool } from 'pg';

import { SyncError } from '../../frontend/src/domain/ledger/sync-contract.ts';
import { createSyncServer } from './sync-http.ts';
import { SyncStore } from './sync-store.ts';

const usage = 'Usage: sync-cli.ts serve | provision | issue-manager <archive-id>';

async function readSealedProvisioning() {
  const maxBytes = 32 * 1024 * 1024 + 2048;
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of process.stdin) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += bytes.length;
    if (total > maxBytes) throw new Error('provisioning_input_too_large');
    chunks.push(bytes);
  }
  let input: unknown;
  try {
    input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('invalid_provisioning_input');
  }
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('invalid_provisioning_input');
  const { id, envelope, recovery } = input as { id?: unknown; envelope?: unknown; recovery?: unknown };
  if (typeof id !== 'string' || Object.keys(input).length !== 3 || !envelope || !recovery) {
    throw new Error('invalid_provisioning_input');
  }
  return { id, envelope, recovery };
}

async function serve(store: SyncStore) {
  const port = Number(process.env.QUADRA_SYNC_PORT ?? '3040');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('invalid_port');
  const server = createSyncServer(store, { allowPlaintext: false });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  process.stderr.write(`Quadra sync listening on 127.0.0.1:${port}\n`);
  const stop = () => server.close();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    await once(server, 'close');
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
  }
}

async function main() {
  const [command, archiveId, ...rest] = process.argv.slice(2);
  if (rest.length || (command !== 'serve' && command !== 'provision' && command !== 'issue-manager') ||
      (command === 'issue-manager' ? !archiveId : archiveId !== undefined)) {
    process.stderr.write(usage + '\n');
    process.exitCode = 1;
    return;
  }
  const connectionString = process.env.QUADRA_DATABASE_URL;
  if (!connectionString) {
    process.stderr.write('QUADRA_DATABASE_URL is required\n');
    process.exitCode = 1;
    return;
  }
  const pool = new Pool({ connectionString });
  try {
    const store = new SyncStore(pool);
    await store.initialize();
    if (command === 'serve') {
      await serve(store);
    } else if (command === 'provision') {
      const input = await readSealedProvisioning();
      const manager = await store.provisionSealedArchive(input.id, input);
      process.stdout.write(JSON.stringify({ archiveId: input.id, ...manager }) + '\n');
    } else {
      const manager = await store.issueSealedManager(archiveId!);
      process.stdout.write(JSON.stringify({ archiveId, ...manager }) + '\n');
    }
  } catch (error) {
    const inputError = error instanceof Error && ['invalid_port', 'invalid_provisioning_input', 'provisioning_input_too_large'].includes(error.message);
    const code = error instanceof SyncError ? error.code : inputError ? error.message : 'sync_unavailable';
    process.stderr.write(code + '\n');
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

await main();

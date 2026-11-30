import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Pool, PoolClient } from 'pg';

import { parseSyncEnvelope } from '../../frontend/src/domain/ledger/sync-envelope.ts';
import type { SyncEnvelope } from '../../frontend/src/domain/ledger/sync-envelope.ts';

import { execute, SyncError, validId, validateState } from '../../frontend/src/domain/ledger/sync-contract.ts';
import type { ArchiveState, Command } from '../../frontend/src/domain/ledger/sync-contract.ts';

const digest = (token: string) => createHash('sha256').update(token).digest('hex');
type SealedState = { envelope: SyncEnvelope; recovery: SyncEnvelope };
type Archive =
  | { id: string; revision: number; state: ArchiveState; mode: 'plain' }
  | { id: string; revision: number; state: SealedState; mode: 'sealed' };

function checkedEnvelope(value: unknown) {
  try {
    return parseSyncEnvelope(value);
  } catch {
    throw new SyncError(400, 'invalid_envelope');
  }
}
type Device = { id: string; archive_id: string; revoked: boolean };
type Receipt = { revision: number; movementId: string | null };

export class SyncStore {
  private readonly pool: Pool;
  constructor(pool: Pool) {
    this.pool = pool;
  }

  async initialize() {
    await this.transaction(async client => {
      await client.query('SELECT pg_advisory_xact_lock(1983570711)');
      await client.query(`
      CREATE TABLE IF NOT EXISTS quadra_sync_archives (
        id uuid PRIMARY KEY,
        revision integer NOT NULL,
        state jsonb NOT NULL
      );
      ALTER TABLE quadra_sync_archives ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'plain'
        CHECK (mode IN ('plain', 'sealed'));
      CREATE TABLE IF NOT EXISTS quadra_sync_devices (
        id uuid PRIMARY KEY,
        archive_id uuid NOT NULL REFERENCES quadra_sync_archives(id),
        token_digest text NOT NULL UNIQUE,
        revoked boolean NOT NULL DEFAULT false
      );
      CREATE TABLE IF NOT EXISTS quadra_sync_operations (
        device_id uuid NOT NULL REFERENCES quadra_sync_devices(id),
        operation_id text NOT NULL,
        command jsonb NOT NULL,
        receipt jsonb NOT NULL,
        PRIMARY KEY (device_id, operation_id)
      );
      `);
    });
  }

  async createArchive(state: ArchiveState) {
    validateState(state);
    const id = randomUUID();
    await this.pool.query('INSERT INTO quadra_sync_archives (id, revision, state) VALUES ($1, 0, $2)', [id, state]);
    return id;
  }

  async createSealedArchive(archiveId: string, input: { envelope: SyncEnvelope; recovery: SyncEnvelope }) {
    const state = { envelope: checkedEnvelope(input.envelope), recovery: checkedEnvelope(input.recovery) };
    await this.pool.query(
      "INSERT INTO quadra_sync_archives (id, revision, state, mode) VALUES ($1, 0, $2, 'sealed')",
      [archiveId, state],
    );
  }

  pullSealed(token: string) {
    return this.withArchive(token, async (_client, archive) => {
      if (archive.mode !== 'sealed') throw new SyncError(409, 'sealed_archive_required');
      return { id: archive.id, revision: archive.revision, ...archive.state };
    });
  }

  pushSealed(token: string, operationId: string, expected: number, content: unknown) {
    if (!validId(operationId)) throw new SyncError(400, 'invalid_operation_id');
    if (!Number.isSafeInteger(expected) || expected < 0) throw new SyncError(400, 'invalid_revision');
    const envelope = checkedEnvelope(content);
    const command = { expected, envelope };
    return this.withArchive(token, async (client, archive, device) => {
      if (archive.mode !== 'sealed') throw new SyncError(409, 'sealed_archive_required');
      const previous = await this.operationReceipt(client, device.id, operationId, command);
      if (previous) return previous;
      if (expected !== archive.revision) throw new SyncError(409, 'archive_changed');
      const receipt = { revision: archive.revision + 1, movementId: null };
      await client.query('UPDATE quadra_sync_archives SET revision = $2, state = $3 WHERE id = $1',
        [archive.id, receipt.revision, { ...archive.state, envelope }]);
      await client.query('INSERT INTO quadra_sync_operations VALUES ($1, $2, $3, $4)', [device.id, operationId, command, receipt]);
      return receipt;
    });
  }

  // Provisioning is out of band until the production identity and recovery model is chosen.
  async issueDevice(archiveId: string) {
    const id = randomUUID();
    const token = randomBytes(32).toString('base64url');
    await this.pool.query('INSERT INTO quadra_sync_devices (id, archive_id, token_digest) VALUES ($1, $2, $3)', [id, archiveId, digest(token)]);
    return { id, token };
  }

  async revokeDevice(archiveId: string, deviceId: string) {
    await this.transaction(async client => {
      await client.query('SELECT id FROM quadra_sync_archives WHERE id = $1 FOR UPDATE', [archiveId]);
      await client.query('UPDATE quadra_sync_devices SET revoked = true WHERE archive_id = $1 AND id = $2', [archiveId, deviceId]);
    });
  }

  pull(token: string) {
    return this.withArchive(token, async (_client, archive) => {
      if (archive.mode !== 'plain') throw new SyncError(409, 'plain_archive_required');
      return { revision: archive.revision, state: archive.state };
    });
  }

  push(token: string, operationId: string, command: Command) {
    if (!validId(operationId)) throw new SyncError(400, 'invalid_operation_id');
    return this.withArchive(token, async (client, archive, device) => {
      if (archive.mode !== 'plain') throw new SyncError(409, 'plain_archive_required');
      const previous = await this.operationReceipt(client, device.id, operationId, command);
      if (previous) return previous;
      let result: ReturnType<typeof execute>;
      try {
        result = execute(archive.state, archive.revision, command);
      } catch (error) {
        if (error instanceof SyncError) throw error;
        throw new SyncError(400, 'invalid_data');
      }
      const { changed, state, movementId } = result;
      const receipt = { revision: archive.revision + (changed ? 1 : 0), movementId };
      if (changed) {
        await client.query('UPDATE quadra_sync_archives SET revision = $2, state = $3 WHERE id = $1', [archive.id, receipt.revision, state]);
      }
      await client.query('INSERT INTO quadra_sync_operations VALUES ($1, $2, $3, $4)', [device.id, operationId, command, receipt]);
      return receipt;
    });
  }

  private async operationReceipt(client: PoolClient, deviceId: string, operationId: string, command: unknown) {
    const previous = (await client.query<{ command: unknown; receipt: Receipt }>(
      'SELECT command, receipt FROM quadra_sync_operations WHERE device_id = $1 AND operation_id = $2', [deviceId, operationId],
    )).rows[0];
    if (previous && !isDeepStrictEqual(previous.command, command)) throw new SyncError(409, 'operation_id_reused');
    return previous?.receipt;
  }

  private withArchive<T>(token: string, run: (client: PoolClient, archive: Archive, device: Device) => Promise<T>) {
    return this.transaction(async client => {
      const key = digest(token);
      const lookup = (await client.query<Device>('SELECT id, archive_id, revoked FROM quadra_sync_devices WHERE token_digest = $1', [key])).rows[0];
      if (!lookup || lookup.revoked) throw new SyncError(401, 'invalid_device');
      const archive = (await client.query<Archive>('SELECT * FROM quadra_sync_archives WHERE id = $1 FOR UPDATE', [lookup.archive_id])).rows[0];
      const device = (await client.query<Device>('SELECT id, archive_id, revoked FROM quadra_sync_devices WHERE id = $1', [lookup.id])).rows[0];
      if (!archive || !device || device.revoked) throw new SyncError(401, 'invalid_device');
      return run(client, archive, device);
    });
  }

  private async transaction<T>(run: (client: PoolClient) => Promise<T>) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await run(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

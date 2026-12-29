import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Pool, PoolClient } from 'pg';

import { parseSyncEnvelope } from '../../frontend/src/domain/ledger/sync-envelope.ts';
import type { SyncEnvelope } from '../../frontend/src/domain/ledger/sync-envelope.ts';

import { execute, SyncError, validId, validateState } from '../../frontend/src/domain/ledger/sync-contract.ts';
import type { ArchiveState, Command } from '../../frontend/src/domain/ledger/sync-contract.ts';
import { SpaceStore } from './space-store.ts';

const digest = (token: string) => createHash('sha256').update(token).digest('hex');
const randomCredential = () => randomBytes(32).toString('base64url');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isSyncCredential(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
}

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
type Device = { id: string; archive_id: string; revoked: boolean; can_manage: boolean; created_at: Date };
type Pairing = { archive_id: string; issued_by: string; redeemed_device_id: string | null };
type FamilyInvite = {
  id: string;
  parent_archive_id: string;
  member_archive_id: string | null;
  claimed: boolean;
  label: string;
  expires_at: Date;
  revoked: boolean;
  expired: boolean;
};
type Receipt = { revision: number; movementId: string | null };

export class SyncStore {
  private readonly pool: Pool;
  /** P8-01: shared spaces live in the same database and share the schema lock. */
  readonly spaces: SpaceStore;
  constructor(pool: Pool) {
    this.pool = pool;
    this.spaces = new SpaceStore(pool);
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
      ALTER TABLE quadra_sync_devices ADD COLUMN IF NOT EXISTS can_manage boolean NOT NULL DEFAULT false;
      ALTER TABLE quadra_sync_devices ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
      CREATE INDEX IF NOT EXISTS quadra_sync_devices_archive_idx ON quadra_sync_devices (archive_id);
      CREATE TABLE IF NOT EXISTS quadra_sync_pairing (
        code_digest text PRIMARY KEY,
        archive_id uuid NOT NULL REFERENCES quadra_sync_archives(id),
        issued_by uuid NOT NULL REFERENCES quadra_sync_devices(id),
        expires_at timestamptz NOT NULL,
        redeemed_device_id uuid UNIQUE REFERENCES quadra_sync_devices(id)
      );
      CREATE INDEX IF NOT EXISTS quadra_sync_pairing_archive_idx ON quadra_sync_pairing (archive_id);
      CREATE TABLE IF NOT EXISTS quadra_sync_family_invites (
        id uuid PRIMARY KEY,
        parent_archive_id uuid NOT NULL REFERENCES quadra_sync_archives(id) ON DELETE CASCADE,
        issued_by uuid NOT NULL REFERENCES quadra_sync_devices(id) ON DELETE CASCADE,
        member_archive_id uuid UNIQUE REFERENCES quadra_sync_archives(id) ON DELETE SET NULL,
        code_digest text NOT NULL UNIQUE,
        label text NOT NULL,
        expires_at timestamptz NOT NULL,
        claimed boolean NOT NULL DEFAULT false,
        revoked boolean NOT NULL DEFAULT false
      );
      CREATE INDEX IF NOT EXISTS quadra_sync_family_parent_idx ON quadra_sync_family_invites (parent_archive_id);
      CREATE TABLE IF NOT EXISTS quadra_sync_operations (
        device_id uuid NOT NULL REFERENCES quadra_sync_devices(id),
        operation_id text NOT NULL,
        command jsonb NOT NULL,
        receipt jsonb NOT NULL,
        PRIMARY KEY (device_id, operation_id)
      );
      `);
      await this.spaces.initialize(client);
    });
  }

  async createArchive(state: ArchiveState) {
    validateState(state);
    const id = randomUUID();
    await this.pool.query('INSERT INTO quadra_sync_archives (id, revision, state) VALUES ($1, 0, $2)', [id, state]);
    return id;
  }

  async createSealedArchive(archiveId: string, input: { envelope: SyncEnvelope; recovery: SyncEnvelope }) {
    await this.insertSealedArchive(this.pool, archiveId, input);
  }

  provisionSealedArchive(archiveId: string, input: { envelope: unknown; recovery: unknown }) {
    return this.transaction(async client => {
      await this.insertSealedArchive(client, archiveId, input);
      return this.insertDevice(client, archiveId, true);
    });
  }

  issueSealedManager(archiveId: string) {
    if (!uuid.test(archiveId)) throw new SyncError(400, 'invalid_archive_id');
    return this.transaction(async client => {
      const [archive] = (await client.query<Pick<Archive, 'id' | 'mode'>>(
        'SELECT id, mode FROM quadra_sync_archives WHERE id = $1 FOR UPDATE', [archiveId],
      )).rows;
      if (!archive || archive.mode !== 'sealed') throw new SyncError(409, 'sealed_archive_required');
      return this.insertDevice(client, archive.id, true);
    });
  }

  private async insertSealedArchive(client: Pool | PoolClient, archiveId: string, input: { envelope: unknown; recovery: unknown }) {
    if (!uuid.test(archiveId)) throw new SyncError(400, 'invalid_archive_id');
    const state = { envelope: checkedEnvelope(input.envelope), recovery: checkedEnvelope(input.recovery) };
    const result = await client.query(
      `INSERT INTO quadra_sync_archives (id, revision, state, mode) VALUES ($1, 0, $2, 'sealed')
       ON CONFLICT (id) DO NOTHING`,
      [archiveId, state],
    );
    if (!result.rowCount) throw new SyncError(409, 'archive_exists');
  }

  private async insertDevice(client: PoolClient, archiveId: string, canManage: boolean) {
    const id = randomUUID();
    const token = randomCredential();
    await client.query(
      'INSERT INTO quadra_sync_devices (id, archive_id, token_digest, can_manage) VALUES ($1, $2, $3, $4)',
      [id, archiveId, digest(token), canManage],
    );
    return { id, token };
  }

  pullSealed(token: string) {
    return this.withArchive(token, async (_client, archive) => {
      if (archive.mode !== 'sealed') throw new SyncError(409, 'sealed_archive_required');
      return { id: archive.id, revision: archive.revision, ...archive.state };
    });
  }

  pushSealed(token: string, operationId: string, expected: number, content: unknown) {
    return this.writeSealed(token, operationId, expected, content);
  }

  rotateSealed(token: string, operationId: string, expected: number, content: unknown, recovery: unknown) {
    return this.writeSealed(token, operationId, expected, content, { recovery });
  }

  deleteSealedArchive(token: string, expected: unknown) {
    if (typeof expected !== 'number' || !Number.isSafeInteger(expected) || expected < 0) {
      throw new SyncError(400, 'invalid_revision');
    }
    return this.withArchive(token, async (client, archive, device) => {
      if (archive.mode !== 'sealed') throw new SyncError(409, 'sealed_archive_required');
      if (!device.can_manage) throw new SyncError(401, 'device_manager_required');
      if (expected !== archive.revision) throw new SyncError(409, 'archive_changed');
      const { rowCount } = await client.query(
        `SELECT 1 FROM quadra_sync_family_invites
         WHERE parent_archive_id = $1 AND member_archive_id IS NOT NULL AND NOT revoked LIMIT 1`,
        [archive.id],
      );
      if (rowCount) throw new SyncError(409, 'family_members_active');
      await client.query('DELETE FROM quadra_sync_pairing WHERE archive_id = $1', [archive.id]);
      await client.query(
        `DELETE FROM quadra_sync_operations AS operation USING quadra_sync_devices AS device
         WHERE operation.device_id = device.id AND device.archive_id = $1`,
        [archive.id],
      );
      await this.spaces.releaseArchive(client, archive.id);
      await client.query('DELETE FROM quadra_sync_devices WHERE archive_id = $1', [archive.id]);
      await client.query('DELETE FROM quadra_sync_archives WHERE id = $1', [archive.id]);
      return { deleted: true as const };
    });
  }

  private writeSealed(token: string, operationId: string, expected: number, content: unknown, rotation?: { recovery: unknown }) {
    if (!validId(operationId)) throw new SyncError(400, 'invalid_operation_id');
    if (!Number.isSafeInteger(expected) || expected < 0) throw new SyncError(400, 'invalid_revision');
    const envelope = checkedEnvelope(content);
    const recovery = rotation ? checkedEnvelope(rotation.recovery) : undefined;
    const command = recovery ? { expected, envelope, recovery } : { expected, envelope };
    // Store only a fingerprint: the sealed envelope can weigh megabytes and the log only proves idempotency.
    const fingerprint = { sha256: createHash('sha256').update(JSON.stringify(command)).digest('hex') };
    return this.withArchive(token, async (client, archive, device) => {
      if (archive.mode !== 'sealed') throw new SyncError(409, 'sealed_archive_required');
      if (rotation && !device.can_manage) throw new SyncError(401, 'device_manager_required');
      const previous = await this.operationReceipt(client, device.id, operationId, command, fingerprint);
      if (previous) return previous;
      if (expected !== archive.revision) throw new SyncError(409, 'archive_changed');
      if (recovery && (isDeepStrictEqual(archive.state.recovery, recovery) || isDeepStrictEqual(archive.state.envelope, envelope))) {
        throw new SyncError(409, 'rotation_payload_unchanged');
      }
      const receipt = { revision: archive.revision + 1, movementId: null };
      await client.query('UPDATE quadra_sync_archives SET revision = $2, state = $3 WHERE id = $1',
        [archive.id, receipt.revision, { recovery: recovery ?? archive.state.recovery, envelope }]);
      if (recovery) {
        await client.query('UPDATE quadra_sync_devices SET revoked = true WHERE archive_id = $1 AND id <> $2 AND NOT revoked',
          [archive.id, device.id]);
        await this.spaces.personalDevicesRevoked(client);
        await client.query('DELETE FROM quadra_sync_pairing WHERE archive_id = $1', [archive.id]);
        await client.query(
          'UPDATE quadra_sync_family_invites SET revoked = true WHERE parent_archive_id = $1 AND NOT claimed',
          [archive.id],
        );
      }
      await client.query('INSERT INTO quadra_sync_operations VALUES ($1, $2, $3, $4)', [device.id, operationId, fingerprint, receipt]);
      return receipt;
    });
  }

  // Trusted operator provisioning creates the first manager of a sealed archive.
  async issueDevice(archiveId: string) {
    const id = randomUUID();
    const token = randomCredential();
    return this.transaction(async client => {
      // Acquire the archive lock before the device lock, as schema initialization does.
      const archive = await client.query<{ mode: string }>(
        'SELECT mode FROM quadra_sync_archives WHERE id = $1 FOR KEY SHARE', [archiveId],
      );
      const archiveRow = archive.rows[0];
      if (!archiveRow) throw new SyncError(401, 'invalid_device');
      await client.query(
        'INSERT INTO quadra_sync_devices (id, archive_id, token_digest, can_manage) VALUES ($1, $2, $3, $4)',
        [id, archiveId, digest(token), archiveRow.mode === 'sealed'],
      );
      return { id, token };
    });
  }

  listSealedDevices(token: string) {
    return this.withArchive(token, async (client, archive, device) => {
      if (archive.mode !== 'sealed') throw new SyncError(409, 'sealed_archive_required');
      const { rows } = await client.query<Device>(
        `SELECT id, created_at, revoked, can_manage FROM quadra_sync_devices
         WHERE archive_id = $1 AND ($2 OR id = $3) ORDER BY created_at, id`,
        [archive.id, device.can_manage, device.id],
      );
      return {
        currentDeviceId: device.id,
        devices: rows.map(row => ({ id: row.id, createdAt: row.created_at.toISOString(), revoked: row.revoked, canManage: row.can_manage })),
      };
    });
  }

  createDevicePairing(token: string) {
    return this.withArchive(token, async (client, archive, device) => {
      if (archive.mode !== 'sealed') throw new SyncError(409, 'sealed_archive_required');
      if (!device.can_manage) throw new SyncError(401, 'device_manager_required');
      // Another invitation supersedes any pending one from the same manager.
      await client.query(
        `DELETE FROM quadra_sync_pairing WHERE archive_id = $1
         AND (expires_at <= clock_timestamp() OR (issued_by = $2 AND redeemed_device_id IS NULL))`,
        [archive.id, device.id],
      );
      const code = randomCredential();
      const { rows } = await client.query<{ expires_at: Date }>(
        `INSERT INTO quadra_sync_pairing (code_digest, archive_id, issued_by, expires_at)
         VALUES ($1, $2, $3, clock_timestamp() + interval '15 minutes') RETURNING expires_at`,
        [digest(code), archive.id, device.id],
      );
      return { code, expiresAt: rows[0]!.expires_at.toISOString() };
    });
  }

  claimDevicePairing(code: unknown, token: unknown) {
    if (!isSyncCredential(code) || !isSyncCredential(token) || code === token) {
      throw new SyncError(400, 'invalid_pairing');
    }
    return this.transaction(async client => {
      const codeDigest = digest(code);
      const tokenDigest = digest(token);
      const [lookup] = (await client.query<Pick<Pairing, 'archive_id'>>(
        'SELECT archive_id FROM quadra_sync_pairing WHERE code_digest = $1', [codeDigest],
      )).rows;
      if (!lookup) throw new SyncError(401, 'invalid_pairing');
      // Use the archive lock for both claims and authorized device changes.
      const [archive] = (await client.query<Pick<Archive, 'id' | 'mode'>>(
        'SELECT id, mode FROM quadra_sync_archives WHERE id = $1 FOR UPDATE', [lookup.archive_id],
      )).rows;
      if (!archive || archive.mode !== 'sealed') throw new SyncError(401, 'invalid_pairing');
      const [pairing] = (await client.query<Pick<Pairing, 'redeemed_device_id'>>(
        `SELECT p.redeemed_device_id FROM quadra_sync_pairing p
         JOIN quadra_sync_devices d ON d.id = p.issued_by AND d.archive_id = p.archive_id
         WHERE p.code_digest = $1 AND p.expires_at > clock_timestamp() AND d.can_manage AND NOT d.revoked`,
        [codeDigest],
      )).rows;
      if (!pairing) throw new SyncError(401, 'invalid_pairing');
      let id = pairing.redeemed_device_id;
      if (id) {
        const [claimed] = (await client.query<Device>(
          'SELECT id FROM quadra_sync_devices WHERE id = $1 AND archive_id = $2 AND token_digest = $3 AND NOT revoked',
          [id, archive.id, tokenDigest],
        )).rows;
        if (!claimed) throw new SyncError(401, 'invalid_pairing');
      } else {
        id = randomUUID();
        const created = await client.query(
          `INSERT INTO quadra_sync_devices (id, archive_id, token_digest) VALUES ($1, $2, $3)
           ON CONFLICT (token_digest) DO NOTHING`,
          [id, archive.id, tokenDigest],
        );
        if (!created.rowCount) throw new SyncError(401, 'invalid_pairing');
        await client.query('UPDATE quadra_sync_pairing SET redeemed_device_id = $2 WHERE code_digest = $1', [codeDigest, id]);
      }
      return { id, archiveId: archive.id, canManage: false };
    });
  }

  revokeSealedDevice(token: string, deviceId: unknown) {
    if (typeof deviceId !== 'string' || !uuid.test(deviceId)) throw new SyncError(400, 'invalid_device_id');
    const id = deviceId.toLowerCase();
    return this.withArchive(token, async (client, archive, device) => {
      if (archive.mode !== 'sealed') throw new SyncError(409, 'sealed_archive_required');
      if (device.id !== id && !device.can_manage) throw new SyncError(401, 'device_manager_required');
      const [target] = (await client.query<Device>(
        'SELECT id, revoked, can_manage FROM quadra_sync_devices WHERE id = $1 AND archive_id = $2',
        [id, archive.id],
      )).rows;
      if (!target) throw new SyncError(401, 'invalid_device');
      if (target.can_manage && !target.revoked) {
        const [other] = (await client.query<Device>(
          'SELECT id FROM quadra_sync_devices WHERE archive_id = $1 AND id <> $2 AND can_manage AND NOT revoked LIMIT 1',
          [archive.id, id],
        )).rows;
        if (!other) throw new SyncError(409, 'last_device_manager');
      }
      await client.query('UPDATE quadra_sync_devices SET revoked = true WHERE id = $1 AND archive_id = $2', [id, archive.id]);
      await this.spaces.personalDevicesRevoked(client);
      return { id, revoked: true };
    });
  }

  private withFamilyManager<T>(token: string, run: (client: PoolClient, archiveId: string, deviceId: string) => Promise<T>) {
    return this.withArchive(token, async (client, archive, device) => {
      if (archive.mode !== 'sealed') throw new SyncError(409, 'sealed_archive_required');
      if (!device.can_manage) throw new SyncError(401, 'device_manager_required');
      return run(client, archive.id, device.id);
    });
  }

  listFamily(token: string) {
    return this.withFamilyManager(token, async (client, archiveId) => {
      const { rows } = await client.query<FamilyInvite>(
        `SELECT invitation.*, invitation.expires_at <= clock_timestamp() OR issuer.revoked AS expired
         FROM quadra_sync_family_invites AS invitation
         JOIN quadra_sync_devices AS issuer ON issuer.id = invitation.issued_by
         WHERE invitation.parent_archive_id = $1 ORDER BY invitation.expires_at DESC, invitation.id`,
        [archiveId],
      );
      return { members: rows.map(row => ({
        id: row.id,
        label: row.label,
        status: row.revoked || (row.claimed && !row.member_archive_id) ? 'revoked'
          : row.claimed ? 'active' : row.expired ? 'expired' : 'invited',
        expiresAt: row.expires_at.toISOString(),
      })) };
    });
  }

  inviteFamily(token: string, label: unknown) {
    if (typeof label !== 'string' || !label.trim() || label.trim().length > 60) throw new SyncError(400, 'invalid_family_label');
    return this.withFamilyManager(token, async (client, archiveId, deviceId) => {
      const { rows: [pending] } = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM quadra_sync_family_invites
         WHERE parent_archive_id = $1 AND NOT claimed AND NOT revoked AND expires_at > clock_timestamp()`,
        [archiveId],
      );
      if (Number(pending?.count ?? 0) >= 20) throw new SyncError(429, 'too_many_invites');
      const code = randomCredential();
      const { rows: [invitation] } = await client.query<{ expires_at: Date }>(
        `INSERT INTO quadra_sync_family_invites (id, parent_archive_id, issued_by, code_digest, label, expires_at)
         VALUES ($1, $2, $3, $4, $5, clock_timestamp() + interval '15 minutes') RETURNING expires_at`,
        [randomUUID(), archiveId, deviceId, digest(code), label.trim()],
      );
      return { code, expiresAt: invitation!.expires_at.toISOString() };
    });
  }

  private async activeFamilyInvite(client: Pool | PoolClient, codeDigest: string) {
    const { rows } = await client.query<FamilyInvite>(
      `SELECT invitation.* FROM quadra_sync_family_invites AS invitation
       JOIN quadra_sync_devices AS issuer ON issuer.id = invitation.issued_by
       WHERE invitation.code_digest = $1 AND NOT invitation.revoked AND NOT issuer.revoked
       AND (invitation.claimed OR invitation.expires_at > clock_timestamp())`,
      [codeDigest],
    );
    return rows[0];
  }

  async isActiveFamilyInvite(code: string) {
    const invitation = await this.activeFamilyInvite(this.pool, digest(code));
    return !!invitation && !invitation.claimed;
  }

  claimFamily(code: string, token: unknown, id: unknown, content: { envelope: unknown; recovery: unknown }) {
    if (!isSyncCredential(token) || token === code || typeof id !== 'string' || !uuid.test(id)) {
      throw new SyncError(400, 'invalid_family_invite');
    }
    const archiveId = id.toLowerCase();
    return this.transaction(async client => {
      const codeDigest = digest(code);
      const lookup = await this.activeFamilyInvite(client, codeDigest);
      if (!lookup) throw new SyncError(401, 'invalid_family_invite');
      await client.query('SELECT id FROM quadra_sync_archives WHERE id = $1 FOR UPDATE', [lookup.parent_archive_id]);
      const invitation = await this.activeFamilyInvite(client, codeDigest);
      if (!invitation) throw new SyncError(401, 'invalid_family_invite');
      if (invitation.claimed) {
        if (archiveId !== invitation.member_archive_id) throw new SyncError(401, 'invalid_family_invite');
        const { rowCount } = await client.query(
          'SELECT 1 FROM quadra_sync_devices WHERE archive_id = $1 AND token_digest = $2 AND NOT revoked',
          [archiveId, digest(token)],
        );
        if (!rowCount) throw new SyncError(401, 'invalid_family_invite');
        return { archiveId };
      }

      await this.insertSealedArchive(client, archiveId, content);
      const created = await client.query(
        `INSERT INTO quadra_sync_devices (id, archive_id, token_digest, can_manage) VALUES ($1, $2, $3, true)
         ON CONFLICT (token_digest) DO NOTHING`, [randomUUID(), archiveId, digest(token)],
      );
      if (!created.rowCount) throw new SyncError(401, 'invalid_family_invite');
      await client.query(
        'UPDATE quadra_sync_family_invites SET claimed = true, member_archive_id = $2 WHERE id = $1',
        [invitation.id, archiveId],
      );
      return { archiveId };
    });
  }

  revokeFamily(token: string, id: unknown) {
    if (typeof id !== 'string' || !uuid.test(id)) throw new SyncError(400, 'invalid_family_invite');
    return this.withFamilyManager(token, async (client, archiveId) => {
      const { rows: [invitation] } = await client.query<FamilyInvite>(
        'SELECT * FROM quadra_sync_family_invites WHERE id = $1 AND parent_archive_id = $2',
        [id, archiveId],
      );
      if (!invitation) throw new SyncError(401, 'invalid_family_invite');
      if (invitation.member_archive_id) {
        await client.query('SELECT id FROM quadra_sync_archives WHERE id = $1 FOR UPDATE', [invitation.member_archive_id]);
        await client.query('UPDATE quadra_sync_devices SET revoked = true WHERE archive_id = $1', [invitation.member_archive_id]);
        await this.spaces.personalDevicesRevoked(client);
        await client.query('DELETE FROM quadra_sync_pairing WHERE archive_id = $1', [invitation.member_archive_id]);
      }
      await client.query('UPDATE quadra_sync_family_invites SET revoked = true WHERE id = $1', [id]);
      return { revoked: true as const };
    });
  }

  async revokeDevice(archiveId: string, deviceId: string) {
    await this.transaction(async client => {
      await client.query('SELECT id FROM quadra_sync_archives WHERE id = $1 FOR UPDATE', [archiveId]);
      await client.query('UPDATE quadra_sync_devices SET revoked = true WHERE archive_id = $1 AND id = $2', [archiveId, deviceId]);
      await this.spaces.personalDevicesRevoked(client);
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

  private async operationReceipt(client: PoolClient, deviceId: string, operationId: string, command: unknown, fingerprint?: unknown) {
    const previous = (await client.query<{ command: unknown; receipt: Receipt }>(
      'SELECT command, receipt FROM quadra_sync_operations WHERE device_id = $1 AND operation_id = $2', [deviceId, operationId],
    )).rows[0];
    // Older sealed rows kept the full command; newer ones keep its fingerprint.
    if (previous && !isDeepStrictEqual(previous.command, command) && !(fingerprint && isDeepStrictEqual(previous.command, fingerprint))) {
      throw new SyncError(409, 'operation_id_reused');
    }
    return previous?.receipt;
  }

  /**
   * Cheap check, before the server reads a request body (up to 16 MB): the token belongs to a device that is not
   * revoked. Every operation checks it again inside its own transaction.
   */
  async isActiveDevice(token: string) {
    const { rows } = await this.pool.query('SELECT 1 FROM quadra_sync_devices WHERE token_digest = $1 AND NOT revoked', [digest(token)]);
    return rows.length > 0;
  }

  private withArchive<T>(token: string, run: (client: PoolClient, archive: Archive, device: Device) => Promise<T>) {
    return this.transaction(async client => {
      const key = digest(token);
      const lookup = (await client.query<Device>('SELECT id, archive_id, revoked FROM quadra_sync_devices WHERE token_digest = $1', [key])).rows[0];
      if (!lookup || lookup.revoked) throw new SyncError(401, 'invalid_device');
      const archive = (await client.query<Archive>('SELECT * FROM quadra_sync_archives WHERE id = $1 FOR UPDATE', [lookup.archive_id])).rows[0];
      const device = (await client.query<Device>('SELECT id, archive_id, revoked, can_manage, created_at FROM quadra_sync_devices WHERE id = $1', [lookup.id])).rows[0];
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

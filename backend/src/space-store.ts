import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { Pool, PoolClient } from 'pg';

import { SyncError, validId } from '../../frontend/src/domain/ledger/sync-contract.ts';
import { parseSyncEnvelope } from '../../frontend/src/domain/ledger/sync-envelope.ts';
import type { SyncEnvelope } from '../../frontend/src/domain/ledger/sync-envelope.ts';

/**
 * P8-01 · Shared spaces on the owner's server.
 *
 * The server keeps, for each space, one sealed copy of the shared accounts (AES-256-GCM with the space key) and, for
 * each member, the space key wrapped with that member's random member key. It never receives the space key, a member
 * key or an invitation code:
 *
 * - an invitation stores the digest of a claim derived from the code and a one-time envelope (the member key sealed
 *   with another key derived from the code); the envelope is deleted as soon as the new member confirms it has it;
 * - credentials are stored as SHA-256 digests. The owner's credentials are bound to devices of the owner's personal
 *   archive: revoking such a device (or rotating the personal keys) disables its owner credential at once;
 * - the owner's secrets travel between the owner's own devices in a vault sealed with a key derived from the personal
 *   archive key, which the server never has.
 *
 * Roles are enforced here: a viewer cannot write, only the owner invites, changes roles, revokes and hands ownership
 * over, and a revocation always rotates the space key in the same transaction.
 */
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const credential = /^[A-Za-z0-9_-]{43}$/;

export type SpaceRole = 'owner' | 'editor' | 'viewer';
type Space = { id: string; revision: number; key_version: number; envelope: SyncEnvelope; owner_archive: string | null; owner_vault: SyncEnvelope | null };
type Member = {
  id: string;
  space_id: string;
  role: SpaceRole;
  status: 'invited' | 'active' | 'revoked';
  key_envelope: SyncEnvelope;
  key_version: number;
  invite_envelope: SyncEnvelope | null;
  owner_handoff: SyncEnvelope | null;
  expired: boolean;
};
type Receipt = { revision: number };

function envelope(value: unknown) {
  try {
    return parseSyncEnvelope(value);
  } catch {
    throw new SyncError(400, 'invalid_envelope');
  }
}

function uuidOf(value: unknown, code = 'invalid_member') {
  if (typeof value !== 'string' || !uuid.test(value)) throw new SyncError(400, code);
  return value.toLowerCase();
}

function revision(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new SyncError(400, 'invalid_revision');
  return value;
}

function invitedRole(value: unknown): Exclude<SpaceRole, 'owner'> {
  if (value !== 'editor' && value !== 'viewer') throw new SyncError(400, 'invalid_role');
  return value;
}

function token(value: unknown, code = 'invalid_space_credential') {
  if (typeof value !== 'string' || !credential.test(value)) throw new SyncError(400, code);
  return value;
}

const fingerprint = (command: unknown) => ({ sha256: createHash('sha256').update(JSON.stringify(command)).digest('hex') });

export class SpaceStore {
  private readonly pool: Pool;
  constructor(pool: Pool) {
    this.pool = pool;
  }

  /** Called by SyncStore.initialize inside its schema lock. */
  async initialize(client: PoolClient) {
    await client.query(`
      CREATE TABLE IF NOT EXISTS quadra_spaces (
        id uuid PRIMARY KEY,
        revision integer NOT NULL CHECK (revision >= 0),
        key_version integer NOT NULL CHECK (key_version >= 1),
        envelope jsonb NOT NULL,
        owner_archive uuid,
        owner_vault jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS quadra_spaces_owner_idx ON quadra_spaces (owner_archive);
      CREATE TABLE IF NOT EXISTS quadra_space_members (
        id uuid PRIMARY KEY,
        space_id uuid NOT NULL REFERENCES quadra_spaces(id) ON DELETE CASCADE,
        role text NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
        status text NOT NULL CHECK (status IN ('invited', 'active', 'revoked')),
        claim_digest text UNIQUE,
        key_envelope jsonb NOT NULL,
        key_version integer NOT NULL,
        invite_envelope jsonb,
        owner_handoff jsonb,
        expires_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS quadra_space_members_space_idx ON quadra_space_members (space_id);
      CREATE TABLE IF NOT EXISTS quadra_space_credentials (
        token_digest text PRIMARY KEY,
        member_id uuid NOT NULL REFERENCES quadra_space_members(id) ON DELETE CASCADE,
        personal_device_id uuid
      );
      CREATE INDEX IF NOT EXISTS quadra_space_credentials_member_idx ON quadra_space_credentials (member_id);
      CREATE TABLE IF NOT EXISTS quadra_space_operations (
        member_id uuid NOT NULL REFERENCES quadra_space_members(id) ON DELETE CASCADE,
        operation_id text NOT NULL,
        command jsonb NOT NULL,
        receipt jsonb NOT NULL,
        PRIMARY KEY (member_id, operation_id)
      );
    `);
  }

  /** A credential works while its member is active and, for an owner device, while that personal device is not revoked. */
  private static readonly activeCredential = `
    FROM quadra_space_credentials AS credential
    JOIN quadra_space_members AS member ON member.id = credential.member_id AND member.status = 'active'
    LEFT JOIN quadra_sync_devices AS device ON device.id = credential.personal_device_id
    WHERE credential.token_digest = $1 AND (credential.personal_device_id IS NULL OR (device.id IS NOT NULL AND NOT device.revoked))`;

  /** Cheap check before reading a large body: the credential belongs to an active member. */
  async isActiveMember(value: string) {
    const { rowCount } = await this.pool.query(`SELECT 1 ${SpaceStore.activeCredential}`, [digest(value)]);
    return !!rowCount;
  }

  /** The personal device behind a bearer token, with its archive. */
  private async personalDevice(client: PoolClient, deviceToken: string) {
    const [device] = (await client.query<{ id: string; archive_id: string }>(
      `SELECT device.id, device.archive_id FROM quadra_sync_devices AS device
       JOIN quadra_sync_archives AS archive ON archive.id = device.archive_id
       WHERE device.token_digest = $1 AND NOT device.revoked AND archive.mode = 'sealed'`,
      [digest(deviceToken)],
    )).rows;
    if (!device) throw new SyncError(401, 'invalid_device');
    return device;
  }

  private async addCredential(client: PoolClient, member: string, value: string, personalDevice: string | null) {
    const created = await client.query(
      'INSERT INTO quadra_space_credentials (token_digest, member_id, personal_device_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
      [digest(value), member, personalDevice],
    );
    if (!created.rowCount) throw new SyncError(409, 'credential_exists');
  }

  /**
   * Creates a space. Only a device of a sealed personal archive on this server can do it: the space belongs to that
   * archive, so the owner's other devices can take part as owner and a revoked device loses it.
   */
  create(deviceToken: string, input: { id?: unknown; memberId?: unknown; token?: unknown; envelope?: unknown; key?: unknown; vault?: unknown }) {
    const spaceId = uuidOf(input.id, 'invalid_space');
    const owner = uuidOf(input.memberId);
    const ownerToken = token(input.token);
    if (ownerToken === deviceToken) throw new SyncError(400, 'invalid_space_credential');
    const sealed = envelope(input.envelope);
    const key = envelope(input.key);
    const vault = envelope(input.vault);
    return this.transaction(async client => {
      const device = await this.personalDevice(client, deviceToken);
      const [existing] = (await client.query<{ member_id: string }>(
        `SELECT credential.member_id FROM quadra_space_credentials AS credential
         JOIN quadra_space_members AS member ON member.id = credential.member_id
         WHERE credential.token_digest = $1 AND member.space_id = $2 AND member.role = 'owner'`,
        [digest(ownerToken), spaceId],
      )).rows;
      // A retry after a lost response.
      if (existing) return { spaceId, memberId: existing.member_id, revision: 0 };
      const taken = await client.query('SELECT 1 FROM quadra_space_members WHERE id = $1', [owner]);
      if (taken.rowCount) throw new SyncError(409, 'member_exists');
      const created = await client.query(
        `INSERT INTO quadra_spaces (id, revision, key_version, envelope, owner_archive, owner_vault) VALUES ($1, 0, 1, $2, $3, $4)
         ON CONFLICT (id) DO NOTHING`,
        [spaceId, sealed, device.archive_id, vault],
      );
      if (!created.rowCount) throw new SyncError(409, 'space_exists');
      await client.query(
        `INSERT INTO quadra_space_members (id, space_id, role, status, key_envelope, key_version) VALUES ($1, $2, 'owner', 'active', $3, 1)`,
        [owner, spaceId, key],
      );
      await this.addCredential(client, owner, ownerToken, device.id);
      return { spaceId, memberId: owner, revision: 0 };
    });
  }

  /** Spaces owned by the caller's personal archive, with the sealed owner vault (for the owner's other devices). */
  owned(deviceToken: string) {
    return this.transaction(async client => {
      const device = await this.personalDevice(client, deviceToken);
      const { rows } = await client.query<{ id: string; member_id: string; owner_vault: SyncEnvelope | null }>(
        `SELECT space.id, member.id AS member_id, space.owner_vault FROM quadra_spaces AS space
         JOIN quadra_space_members AS member ON member.space_id = space.id AND member.role = 'owner'
         WHERE space.owner_archive = $1 ORDER BY space.created_at, space.id`,
        [device.archive_id],
      );
      return { spaces: rows.map(row => ({ id: row.id, memberId: row.member_id, vault: row.owner_vault })) };
    });
  }

  /** Another device of the owner's personal archive gets its own owner credential, bound to that device. */
  linkOwnerDevice(deviceToken: string, input: { spaceId?: unknown; token?: unknown }) {
    const spaceId = uuidOf(input.spaceId, 'invalid_space');
    const ownerToken = token(input.token);
    return this.transaction(async client => {
      const device = await this.personalDevice(client, deviceToken);
      const [space] = (await client.query<Space>('SELECT * FROM quadra_spaces WHERE id = $1 FOR UPDATE', [spaceId])).rows;
      if (!space || space.owner_archive !== device.archive_id) throw new SyncError(403, 'space_owner_required');
      const [owner] = (await client.query<{ id: string }>(
        "SELECT id FROM quadra_space_members WHERE space_id = $1 AND role = 'owner' AND status = 'active'", [spaceId],
      )).rows;
      if (!owner) throw new SyncError(409, 'space_owner_missing');
      const [existing] = (await client.query<{ member_id: string }>(
        'SELECT member_id FROM quadra_space_credentials WHERE token_digest = $1', [digest(ownerToken)],
      )).rows;
      if (existing?.member_id === owner.id) return { memberId: owner.id };
      await this.addCredential(client, owner.id, ownerToken, device.id);
      return { memberId: owner.id };
    });
  }

  /** The owner's devices replace the sealed vault (after an invitation, a hand-off or a personal key rotation). */
  saveOwnerVault(deviceToken: string, input: { spaceId?: unknown; vault?: unknown }) {
    const spaceId = uuidOf(input.spaceId, 'invalid_space');
    const vault = envelope(input.vault);
    return this.transaction(async client => {
      const device = await this.personalDevice(client, deviceToken);
      const { rowCount } = await client.query(
        'UPDATE quadra_spaces SET owner_vault = $3 WHERE id = $1 AND owner_archive = $2', [spaceId, device.archive_id, vault],
      );
      if (!rowCount) throw new SyncError(403, 'space_owner_required');
      return { saved: true as const };
    });
  }

  /**
   * The owner of a space without a personal archive behind it (after a hand-over) ties it to the personal archive of
   * the calling device: from then on that archive's devices can take part as owner. The member credential proves the
   * ownership and becomes bound to the calling device.
   */
  anchor(deviceToken: string, input: { token?: unknown; vault?: unknown }) {
    const memberToken = token(input.token);
    const vault = envelope(input.vault);
    return this.transaction(async client => {
      const device = await this.personalDevice(client, deviceToken);
      const [found] = (await client.query<{ member_id: string; space_id: string; role: string }>(
        `SELECT member.id AS member_id, member.space_id, member.role ${SpaceStore.activeCredential}`, [digest(memberToken)],
      )).rows;
      if (!found || found.role !== 'owner') throw new SyncError(403, 'space_owner_required');
      const [space] = (await client.query<Space>('SELECT * FROM quadra_spaces WHERE id = $1 FOR UPDATE', [found.space_id])).rows;
      if (!space || (space.owner_archive && space.owner_archive !== device.archive_id)) throw new SyncError(409, 'space_owner_archive');
      await client.query('UPDATE quadra_spaces SET owner_archive = $2, owner_vault = $3 WHERE id = $1', [space.id, device.archive_id, vault]);
      await client.query('UPDATE quadra_space_credentials SET personal_device_id = $2 WHERE token_digest = $1', [digest(memberToken), device.id]);
      return { spaceId: space.id };
    });
  }

  /**
   * The invitee proves the invitation with the claim (an HMAC of the code) and registers its own credential. The reply
   * carries the one-time envelope with its member key; it stays on the server only until the member confirms it.
   */
  claim(input: { claim?: unknown; token?: unknown }) {
    const claim = token(input.claim, 'invalid_space_invite');
    const memberToken = token(input.token, 'invalid_space_invite');
    if (claim === memberToken) throw new SyncError(400, 'invalid_space_invite');
    const claimDigest = digest(claim);
    const tokenDigest = digest(memberToken);
    return this.transaction(async client => {
      const [lookup] = (await client.query<{ space_id: string }>(
        'SELECT space_id FROM quadra_space_members WHERE claim_digest = $1', [claimDigest],
      )).rows;
      if (!lookup) throw new SyncError(401, 'invalid_space_invite');
      await client.query('SELECT id FROM quadra_spaces WHERE id = $1 FOR UPDATE', [lookup.space_id]);
      const [member] = (await client.query<Member>(
        `SELECT *, expires_at IS NOT NULL AND expires_at <= clock_timestamp() AS expired
         FROM quadra_space_members WHERE claim_digest = $1`, [claimDigest],
      )).rows;
      if (!member) throw new SyncError(401, 'invalid_space_invite');
      if (member.status === 'active') {
        // A retry after a lost response, with the same credential, before the member confirmed the envelope.
        const { rowCount } = await client.query(
          'SELECT 1 FROM quadra_space_credentials WHERE token_digest = $1 AND member_id = $2', [tokenDigest, member.id],
        );
        if (!rowCount || !member.invite_envelope) throw new SyncError(401, 'invalid_space_invite');
      } else {
        if (member.status !== 'invited' || member.expired || !member.invite_envelope) throw new SyncError(401, 'invalid_space_invite');
        await client.query("UPDATE quadra_space_members SET status = 'active', expires_at = NULL WHERE id = $1", [member.id]);
        await this.addCredential(client, member.id, memberToken, null).catch(() => { throw new SyncError(401, 'invalid_space_invite'); });
      }
      return { spaceId: member.space_id, memberId: member.id, role: member.role, invite: member.invite_envelope };
    });
  }

  pull(value: string) {
    return this.withMember(value, async (client, space, member) => {
      const { rows } = await client.query<Member>(
        `SELECT id, role, status, expires_at IS NOT NULL AND expires_at <= clock_timestamp() AS expired
         FROM quadra_space_members WHERE space_id = $1 ORDER BY created_at, id`,
        [space.id],
      );
      return {
        id: space.id,
        revision: space.revision,
        keyVersion: space.key_version,
        envelope: space.envelope,
        memberId: member.id,
        role: member.role,
        key: member.key_envelope,
        // Owner only: whether a personal archive stands behind the ownership, and the secrets handed over to it.
        ...(member.role === 'owner' ? { anchored: !!space.owner_archive, handoff: member.owner_handoff } : {}),
        members: rows.map(row => ({
          id: row.id,
          role: row.role,
          status: row.status === 'invited' && row.expired ? 'expired' : row.status,
        })),
      };
    });
  }

  /** The member confirms it stored what the one-time envelopes carried: they are deleted from the server. */
  acknowledge(value: string, input: { invite?: unknown; handoff?: unknown }) {
    return this.withMember(value, async (client, _space, member) => {
      if (input.invite === true) await client.query('UPDATE quadra_space_members SET invite_envelope = NULL WHERE id = $1', [member.id]);
      if (input.handoff === true) await client.query('UPDATE quadra_space_members SET owner_handoff = NULL WHERE id = $1', [member.id]);
      return { acknowledged: true as const };
    });
  }

  push(value: string, input: { id?: unknown; expected?: unknown; envelope?: unknown }) {
    if (typeof input.id !== 'string' || !validId(input.id)) throw new SyncError(400, 'invalid_operation_id');
    const expected = revision(input.expected);
    const sealed = envelope(input.envelope);
    const command = { expected, envelope: sealed };
    return this.withMember(value, async (client, space, member) => {
      if (member.role === 'viewer') throw new SyncError(403, 'space_read_only');
      const previous = await this.receipt(client, member.id, input.id as string, command);
      if (previous) return previous;
      if (expected !== space.revision) throw new SyncError(409, 'archive_changed');
      const receipt = { revision: space.revision + 1 };
      await client.query('UPDATE quadra_spaces SET revision = $2, envelope = $3 WHERE id = $1', [space.id, receipt.revision, sealed]);
      await client.query('INSERT INTO quadra_space_operations VALUES ($1, $2, $3, $4)',
        [member.id, input.id, fingerprint(command), receipt]);
      return receipt;
    });
  }

  invite(value: string, input: { memberId?: unknown; role?: unknown; claim?: unknown; key?: unknown; keyVersion?: unknown; invite?: unknown }) {
    const id = uuidOf(input.memberId);
    const role = invitedRole(input.role);
    const claimDigest = digest(token(input.claim, 'invalid_space_invite'));
    const key = envelope(input.key);
    const invite = envelope(input.invite);
    const keyVersion = revision(input.keyVersion);
    return this.withOwner(value, async (client, space) => {
      if (keyVersion !== space.key_version) throw new SyncError(409, 'space_key_changed');
      const created = await client.query<{ expires_at: Date }>(
        `INSERT INTO quadra_space_members (id, space_id, role, status, claim_digest, key_envelope, key_version, invite_envelope, expires_at)
         VALUES ($1, $2, $3, 'invited', $4, $5, $6, $7, clock_timestamp() + interval '24 hours')
         ON CONFLICT DO NOTHING RETURNING expires_at`,
        [id, space.id, role, claimDigest, key, keyVersion, invite],
      );
      if (!created.rowCount) throw new SyncError(409, 'member_exists');
      return { memberId: id, expiresAt: created.rows[0]!.expires_at.toISOString() };
    });
  }

  setRole(value: string, input: { memberId?: unknown; role?: unknown }) {
    const id = uuidOf(input.memberId);
    const role = invitedRole(input.role);
    return this.withOwner(value, async (client, space) => {
      const { rowCount } = await client.query(
        `UPDATE quadra_space_members SET role = $3 WHERE id = $1 AND space_id = $2 AND role <> 'owner'
         AND status IN ('invited', 'active')`,
        [id, space.id, role],
      );
      if (!rowCount) throw new SyncError(404, 'member_not_found');
      return { memberId: id, role };
    });
  }

  /**
   * Hands ownership to another active member. The previous owner becomes an editor and keeps its credentials as such;
   * the new owner receives the member keys sealed with its own member key (the server cannot open them) and no longer
   * depends on the previous owner's personal archive.
   */
  transfer(value: string, input: { memberId?: unknown; handoff?: unknown }) {
    const id = uuidOf(input.memberId);
    const handoff = envelope(input.handoff);
    return this.withOwner(value, async (client, space, owner) => {
      if (id === owner.id) throw new SyncError(400, 'invalid_member');
      const { rowCount } = await client.query(
        `UPDATE quadra_space_members SET role = 'owner', owner_handoff = $3 WHERE id = $1 AND space_id = $2 AND status = 'active'`,
        [id, space.id, handoff],
      );
      if (!rowCount) throw new SyncError(404, 'member_not_found');
      await client.query("UPDATE quadra_space_members SET role = 'editor', owner_handoff = NULL WHERE id = $1", [owner.id]);
      // The previous owner's devices keep editor access only through credentials not tied to its personal archive.
      await client.query('UPDATE quadra_spaces SET owner_archive = NULL, owner_vault = NULL WHERE id = $1', [space.id]);
      return { memberId: id };
    });
  }

  /**
   * Revokes a member (or a pending invitation) and rotates the space key in one transaction. The owner sends the copy
   * sealed with the new key and the new key wrapped for every member that keeps access: the revoked member gets
   * nothing, and the server refuses its credentials from now on.
   */
  revoke(value: string, input: { id?: unknown; memberId?: unknown; expected?: unknown; keyVersion?: unknown; envelope?: unknown; keys?: unknown }) {
    if (typeof input.id !== 'string' || !validId(input.id)) throw new SyncError(400, 'invalid_operation_id');
    const target = uuidOf(input.memberId);
    const expected = revision(input.expected);
    const keyVersion = revision(input.keyVersion);
    const sealed = envelope(input.envelope);
    if (!Array.isArray(input.keys) || input.keys.length > 200) throw new SyncError(400, 'invalid_space_keys');
    const keys = new Map<string, SyncEnvelope>();
    for (const item of input.keys as unknown[]) {
      const entry = item as { memberId?: unknown; key?: unknown } | null;
      const id = uuidOf(entry?.memberId);
      if (keys.has(id) || id === target) throw new SyncError(400, 'invalid_space_keys');
      keys.set(id, envelope(entry?.key));
    }
    const command = { target, expected, keyVersion, envelope: sealed, keys: [...keys].sort(([a], [b]) => a.localeCompare(b)) };
    return this.withOwner(value, async (client, space, owner) => {
      const previous = await this.receipt(client, owner.id, input.id as string, command);
      if (previous) return previous;
      if (expected !== space.revision) throw new SyncError(409, 'archive_changed');
      if (keyVersion !== space.key_version + 1) throw new SyncError(409, 'space_key_changed');
      const { rows } = await client.query<Member>(
        `SELECT id, role, status, expires_at IS NOT NULL AND expires_at <= clock_timestamp() AS expired
         FROM quadra_space_members WHERE space_id = $1`, [space.id],
      );
      const subject = rows.find(row => row.id === target);
      if (!subject || subject.role === 'owner' || subject.status === 'revoked') throw new SyncError(404, 'member_not_found');
      const keeping = rows.filter(row => row.id !== target && row.status !== 'revoked');
      const required = keeping.filter(row => row.status === 'active' || !row.expired);
      // Every member that keeps access needs the new key; an expired invitation may get one or not.
      if (required.some(row => !keys.has(row.id)) || [...keys.keys()].some(id => !keeping.some(row => row.id === id))) {
        throw new SyncError(409, 'space_members_changed');
      }
      await client.query(
        `UPDATE quadra_space_members SET status = 'revoked', key_envelope = '{}'::jsonb, invite_envelope = NULL, owner_handoff = NULL
         WHERE id = $1`, [target],
      );
      await client.query('DELETE FROM quadra_space_credentials WHERE member_id = $1', [target]);
      await client.query('DELETE FROM quadra_space_operations WHERE member_id = $1', [target]);
      for (const [id, key] of keys) {
        await client.query('UPDATE quadra_space_members SET key_envelope = $2, key_version = $3 WHERE id = $1', [id, key, keyVersion]);
      }
      const receipt = { revision: space.revision + 1 };
      await client.query('UPDATE quadra_spaces SET revision = $2, key_version = $3, envelope = $4 WHERE id = $1',
        [space.id, receipt.revision, keyVersion, sealed]);
      await client.query('INSERT INTO quadra_space_operations VALUES ($1, $2, $3, $4)',
        [owner.id, input.id, fingerprint(command), receipt]);
      return receipt;
    });
  }

  /**
   * Before a personal archive's devices are deleted: credentials of revoked devices go, the others stop depending on
   * the device rows, and the spaces stop belonging to the deleted archive.
   */
  async releaseArchive(client: PoolClient, archiveId: string) {
    await client.query(
      `DELETE FROM quadra_space_credentials WHERE personal_device_id IN
       (SELECT id FROM quadra_sync_devices WHERE archive_id = $1 AND revoked)`, [archiveId],
    );
    await client.query(
      `UPDATE quadra_space_credentials SET personal_device_id = NULL WHERE personal_device_id IN
       (SELECT id FROM quadra_sync_devices WHERE archive_id = $1)`, [archiveId],
    );
    await client.query('UPDATE quadra_spaces SET owner_archive = NULL, owner_vault = NULL WHERE owner_archive = $1', [archiveId]);
  }

  private async receipt(client: PoolClient, member: string, operationId: string, command: unknown) {
    const [previous] = (await client.query<{ command: unknown; receipt: Receipt }>(
      'SELECT command, receipt FROM quadra_space_operations WHERE member_id = $1 AND operation_id = $2', [member, operationId],
    )).rows;
    if (previous && !isDeepStrictEqual(previous.command, fingerprint(command))) throw new SyncError(409, 'operation_id_reused');
    return previous?.receipt;
  }

  private withOwner<T>(value: string, run: (client: PoolClient, space: Space, member: Member) => Promise<T>) {
    return this.withMember(value, async (client, space, member) => {
      if (member.role !== 'owner') throw new SyncError(403, 'space_owner_required');
      return run(client, space, member);
    });
  }

  private withMember<T>(value: string, run: (client: PoolClient, space: Space, member: Member) => Promise<T>) {
    return this.transaction(async client => {
      const key = digest(value);
      const [lookup] = (await client.query<{ space_id: string }>(`SELECT member.space_id ${SpaceStore.activeCredential}`, [key])).rows;
      if (!lookup) throw new SyncError(401, 'invalid_device');
      // The space row is the lock: membership changes and writes of one space are serialized.
      const [space] = (await client.query<Space>('SELECT * FROM quadra_spaces WHERE id = $1 FOR UPDATE', [lookup.space_id])).rows;
      const [member] = (await client.query<Member>(`SELECT member.*, false AS expired ${SpaceStore.activeCredential}`, [key])).rows;
      if (!space || !member || member.space_id !== space.id) throw new SyncError(401, 'invalid_device');
      return run(client, space, member);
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

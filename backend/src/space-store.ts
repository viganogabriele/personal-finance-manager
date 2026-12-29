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
 * each member and key version, the space key sealed to that member's X25519 public key. Members create their key pairs
 * on their own devices: the server and the owner only ever see public keys. Nothing the server stores opens a space:
 *
 * - an invitation stores the digest of a claim derived from the code. The invitee registers its public key with a proof
 *   made with another secret derived from the code (which only the owner and the invitee know); the owner checks the
 *   proof before granting the space key. A code read later (a log) cannot be used: the invitation is already claimed.
 * - each new space key comes with a proof made with the previous one, so a member only accepts a key chain that starts
 *   from a key it already trusted (its first grant, proven with the invitation secret).
 * - credentials are stored as SHA-256 digests. The owner's credentials are bound to devices of the owner's personal
 *   archive: revoking such a device (or rotating the personal keys) disables its owner credential at once and asks the
 *   owner to rotate the space key and its own key pair.
 * - the owner's secrets travel between the owner's own devices in a vault sealed with a key derived from the personal
 *   archive key, which the server never has.
 *
 * Roles are enforced here: a viewer cannot write; only the owner invites, grants, changes roles, rotates, revokes and
 * hands ownership over. Revoking a member, handing the space over and losing an owner device all end in a key rotation
 * that leaves out everyone who should no longer read it.
 */
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const credential = /^[A-Za-z0-9_-]{43}$/;
const publicKey = /^[0-9a-f]{64}$/;
const proof = /^[0-9a-f]{64}$/;
const signature = /^[0-9a-f]{128}$/;
type ChainEntry = { epoch: number; memberId: string; identity: string; signature: string | null };

export type SpaceRole = 'owner' | 'editor' | 'viewer';
type Space = {
  id: string; revision: number; key_version: number; envelope: SyncEnvelope; owner_archive: string | null; owner_vault: SyncEnvelope | null;
  rotation_required: 'transfer' | 'device' | null;
  owner_chain: ChainEntry[];
};
type Member = {
  id: string;
  space_id: string;
  role: SpaceRole;
  status: 'invited' | 'active' | 'revoked';
  public_key: string | null;
  signing_key: string | null;
  registration_proof: string | null;
  expires_at: Date | null;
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

function hex(value: unknown, pattern: RegExp, code: string) {
  if (typeof value !== 'string' || !pattern.test(value)) throw new SyncError(400, code);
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
        rotation_required text CHECK (rotation_required IN ('transfer', 'device')),
        owner_chain jsonb NOT NULL DEFAULT '[]'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS quadra_spaces_owner_idx ON quadra_spaces (owner_archive);
      CREATE TABLE IF NOT EXISTS quadra_space_members (
        id uuid PRIMARY KEY,
        space_id uuid NOT NULL REFERENCES quadra_spaces(id) ON DELETE CASCADE,
        role text NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
        status text NOT NULL CHECK (status IN ('invited', 'active', 'revoked')),
        claim_digest text UNIQUE,
        public_key text,
        signing_key text,
        registration_proof text,
        owner_handoff jsonb,
        expires_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS quadra_space_members_space_idx ON quadra_space_members (space_id);
      CREATE TABLE IF NOT EXISTS quadra_space_member_keys (
        member_id uuid NOT NULL REFERENCES quadra_space_members(id) ON DELETE CASCADE,
        version integer NOT NULL,
        envelope jsonb NOT NULL,
        grant_proof text,
        PRIMARY KEY (member_id, version)
      );
      CREATE TABLE IF NOT EXISTS quadra_space_key_proofs (
        space_id uuid NOT NULL REFERENCES quadra_spaces(id) ON DELETE CASCADE,
        version integer NOT NULL,
        epoch integer NOT NULL,
        signature text NOT NULL,
        PRIMARY KEY (space_id, version)
      );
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

  /**
   * Personal devices were revoked (one device, a key rotation, a family access): their owner credentials go, and every
   * space they could manage needs a new space key and a new owner key pair, which the remaining owner devices create.
   */
  async personalDevicesRevoked(client: PoolClient) {
    await client.query(
      `UPDATE quadra_spaces SET rotation_required = 'device' WHERE id IN (
         SELECT member.space_id FROM quadra_space_credentials AS credential
         JOIN quadra_space_members AS member ON member.id = credential.member_id
         JOIN quadra_sync_devices AS device ON device.id = credential.personal_device_id
         WHERE device.revoked AND member.role = 'owner')`,
    );
    await client.query(
      `DELETE FROM quadra_space_credentials WHERE personal_device_id IN (SELECT id FROM quadra_sync_devices WHERE revoked)`,
    );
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
  create(deviceToken: string, input: { id?: unknown; memberId?: unknown; token?: unknown; publicKey?: unknown; signingKey?: unknown; envelope?: unknown; key?: unknown; vault?: unknown }) {
    const spaceId = uuidOf(input.id, 'invalid_space');
    const owner = uuidOf(input.memberId);
    const ownerToken = token(input.token);
    if (ownerToken === deviceToken) throw new SyncError(400, 'invalid_space_credential');
    const ownerPublic = hex(input.publicKey, publicKey, 'invalid_public_key');
    const ownerIdentity = hex(input.signingKey, publicKey, 'invalid_public_key');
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
        `INSERT INTO quadra_spaces (id, revision, key_version, envelope, owner_archive, owner_vault, owner_chain) VALUES ($1, 0, 1, $2, $3, $4, $5)
         ON CONFLICT (id) DO NOTHING`,
        [spaceId, sealed, device.archive_id, vault, JSON.stringify([{ epoch: 0, memberId: owner, identity: ownerIdentity, signature: null }])],
      );
      if (!created.rowCount) throw new SyncError(409, 'space_exists');
      await client.query(
        `INSERT INTO quadra_space_members (id, space_id, role, status, public_key, signing_key) VALUES ($1, $2, 'owner', 'active', $3, $4)`,
        [owner, spaceId, ownerPublic, ownerIdentity],
      );
      await client.query('INSERT INTO quadra_space_member_keys (member_id, version, envelope) VALUES ($1, 1, $2)', [owner, key]);
      await this.addCredential(client, owner, ownerToken, device.id);
      return { spaceId, memberId: owner, revision: 0 };
    });
  }

  /** Spaces owned by the caller's personal archive, with the sealed owner vault (for the owner's other devices). */
  owned(deviceToken: string) {
    return this.transaction(async client => {
      const device = await this.personalDevice(client, deviceToken);
      const { rows } = await client.query<{ id: string; member_id: string; owner_vault: SyncEnvelope | null; rotation_required: string | null }>(
        `SELECT space.id, member.id AS member_id, space.owner_vault, space.rotation_required FROM quadra_spaces AS space
         JOIN quadra_space_members AS member ON member.space_id = space.id AND member.role = 'owner'
         WHERE space.owner_archive = $1 ORDER BY space.created_at, space.id`,
        [device.archive_id],
      );
      return { spaces: rows.map(row => ({ id: row.id, memberId: row.member_id, vault: row.owner_vault, rotationRequired: row.rotation_required })) };
    });
  }

  /** Another device of the owner's personal archive gets its own owner credential, bound to that device. */
  linkOwnerDevice(deviceToken: string, input: { spaceId?: unknown; token?: unknown }) {
    const spaceId = uuidOf(input.spaceId, 'invalid_space');
    const ownerToken = token(input.token);
    if (ownerToken === deviceToken) throw new SyncError(400, 'invalid_space_credential');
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

  /** The owner's devices replace the sealed vault (after an invitation, a grant, a rotation or a personal key rotation). */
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
   * the calling device. The member credential proves the ownership and becomes bound to the calling device.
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

  /** Which space an unused invitation leads to, without using it (the app refuses to join a space twice). */
  async peek(input: { claim?: unknown }) {
    const claimDigest = digest(token(input.claim, 'invalid_space_invite'));
    const { rows: [member] } = await this.pool.query<{ space_id: string; id: string; expires_at: Date }>(
      `SELECT space_id, id, expires_at FROM quadra_space_members WHERE claim_digest = $1 AND status = 'invited'
       AND expires_at > clock_timestamp()`, [claimDigest],
    );
    if (!member) throw new SyncError(401, 'invalid_space_invite');
    return { spaceId: member.space_id, memberId: member.id, expiresAt: member.expires_at.toISOString() };
  }

  /**
   * The invitee proves the invitation with the claim (an HMAC of the code), registers its credential and its public key
   * with a proof only the owner can check. It receives the space key once the owner granted it.
   */
  claim(input: { claim?: unknown; token?: unknown; publicKey?: unknown; signingKey?: unknown; proof?: unknown }) {
    const claim = token(input.claim, 'invalid_space_invite');
    const memberToken = token(input.token, 'invalid_space_invite');
    if (claim === memberToken) throw new SyncError(400, 'invalid_space_invite');
    const memberPublic = hex(input.publicKey, publicKey, 'invalid_public_key');
    const memberIdentity = hex(input.signingKey, publicKey, 'invalid_public_key');
    const registration = hex(input.proof, proof, 'invalid_space_invite');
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
        // A retry after a lost response, with the same credential and key.
        const { rowCount } = await client.query(
          'SELECT 1 FROM quadra_space_credentials WHERE token_digest = $1 AND member_id = $2', [tokenDigest, member.id],
        );
        if (!rowCount || member.public_key !== memberPublic || member.signing_key !== memberIdentity) throw new SyncError(401, 'invalid_space_invite');
      } else {
        if (member.status !== 'invited' || member.expired) throw new SyncError(401, 'invalid_space_invite');
        await client.query(
          "UPDATE quadra_space_members SET status = 'active', public_key = $2, signing_key = $3, registration_proof = $4 WHERE id = $1",
          [member.id, memberPublic, memberIdentity, registration],
        );
        await this.addCredential(client, member.id, memberToken, null).catch(() => { throw new SyncError(401, 'invalid_space_invite'); });
      }
      return { spaceId: member.space_id, memberId: member.id, role: member.role };
    });
  }

  pull(value: string) {
    return this.withMember(value, async (client, space, member) => {
      const { rows } = await client.query<Member & { current: boolean }>(
        `SELECT member.id, member.role, member.status, member.public_key, member.signing_key, member.registration_proof, member.expires_at,
           member.status = 'invited' AND member.expires_at IS NOT NULL AND member.expires_at <= clock_timestamp() AS expired,
           EXISTS (SELECT 1 FROM quadra_space_member_keys AS key WHERE key.member_id = member.id AND key.version = $2) AS current
         FROM quadra_space_members AS member WHERE member.space_id = $1 ORDER BY member.created_at, member.id`,
        [space.id, space.key_version],
      );
      const keys = (await client.query<{ version: number; envelope: SyncEnvelope; grant_proof: string | null }>(
        'SELECT version, envelope, grant_proof FROM quadra_space_member_keys WHERE member_id = $1 ORDER BY version', [member.id],
      )).rows;
      const proofs = (await client.query<{ version: number; epoch: number; signature: string }>(
        'SELECT version, epoch, signature FROM quadra_space_key_proofs WHERE space_id = $1 ORDER BY version', [space.id],
      )).rows;
      return {
        id: space.id,
        revision: space.revision,
        keyVersion: space.key_version,
        envelope: space.envelope,
        memberId: member.id,
        role: member.role,
        keys: keys.map(row => ({ version: row.version, envelope: row.envelope, grantProof: row.grant_proof })),
        proofs: Object.fromEntries(proofs.map(row => [row.version, { epoch: row.epoch, signature: row.signature }])),
        ownerChain: space.owner_chain,
        // A revoked owner device still knows the current key: members wait for the new one before writing.
        rotationPending: space.rotation_required === 'device',
        ...(member.role === 'owner' ? {
          anchored: !!space.owner_archive,
          handoff: member.owner_handoff,
          rotationRequired: space.rotation_required,
          pending: rows.filter(row => row.status === 'active' && !row.current && row.public_key)
            .map(row => ({ memberId: row.id, publicKey: row.public_key, signingKey: row.signing_key, proof: row.registration_proof,
              expiresAt: row.expires_at?.toISOString() ?? null })),
          publicKeys: Object.fromEntries(rows.filter(row => row.public_key).map(row => [row.id, row.public_key])),
        } : {}),
        members: rows.map(row => ({
          id: row.id,
          role: row.role,
          status: row.status === 'invited' && row.expired ? 'expired' : row.status,
          granted: row.current,
        })),
      };
    });
  }

  /** The new owner confirms it stored the hand-over: the envelope is deleted. */
  acknowledge(value: string, input: { handoff?: unknown }) {
    return this.withMember(value, async (client, _space, member) => {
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
      // The current key may be in the hands of a lost owner device: only the owner writes until the key changes.
      if (space.rotation_required === 'device' && member.role !== 'owner') throw new SyncError(409, 'space_rotation_pending');
      if (expected !== space.revision) throw new SyncError(409, 'archive_changed');
      const receipt = { revision: space.revision + 1 };
      await client.query('UPDATE quadra_spaces SET revision = $2, envelope = $3 WHERE id = $1', [space.id, receipt.revision, sealed]);
      await client.query('INSERT INTO quadra_space_operations VALUES ($1, $2, $3, $4)',
        [member.id, input.id, fingerprint(command), receipt]);
      return receipt;
    });
  }

  invite(value: string, input: { memberId?: unknown; role?: unknown; claim?: unknown }) {
    const id = uuidOf(input.memberId);
    const role = invitedRole(input.role);
    const claimDigest = digest(token(input.claim, 'invalid_space_invite'));
    return this.withOwner(value, async (client, space) => {
      const { rows: [pending] } = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM quadra_space_members
         WHERE space_id = $1 AND status = 'invited' AND expires_at > clock_timestamp()`,
        [space.id],
      );
      if (Number(pending?.count ?? 0) >= 20) throw new SyncError(429, 'too_many_invites');
      const created = await client.query<{ expires_at: Date }>(
        `INSERT INTO quadra_space_members (id, space_id, role, status, claim_digest, expires_at)
         VALUES ($1, $2, $3, 'invited', $4, clock_timestamp() + interval '24 hours')
         ON CONFLICT DO NOTHING RETURNING expires_at`,
        [id, space.id, role, claimDigest],
      );
      if (!created.rowCount) throw new SyncError(409, 'member_exists');
      return { memberId: id, expiresAt: created.rows[0]!.expires_at.toISOString() };
    });
  }

  /** The owner, after checking the registration proof, gives a new member the current space key. */
  grant(value: string, input: { memberId?: unknown; keyVersion?: unknown; key?: unknown; proof?: unknown }) {
    const id = uuidOf(input.memberId);
    const keyVersion = revision(input.keyVersion);
    const key = envelope(input.key);
    const grantProof = hex(input.proof, proof, 'invalid_grant');
    return this.withOwner(value, async (client, space) => {
      if (keyVersion !== space.key_version) throw new SyncError(409, 'space_key_changed');
      const { rowCount } = await client.query(
        `INSERT INTO quadra_space_member_keys (member_id, version, envelope, grant_proof)
         SELECT id, $3, $4, $5 FROM quadra_space_members WHERE id = $1 AND space_id = $2 AND status = 'active' AND public_key IS NOT NULL
         ON CONFLICT DO NOTHING`,
        [id, space.id, keyVersion, key, grantProof],
      );
      if (!rowCount) throw new SyncError(409, 'member_not_waiting');
      return { memberId: id };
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

  /** Members waiting for an invitation or a key: only the owner holds their secrets, so they end with the owner. */
  private async dropPending(client: PoolClient, space: Space) {
    const { rows } = await client.query<{ id: string }>(
      `UPDATE quadra_space_members AS member SET status = 'revoked', public_key = NULL, registration_proof = NULL
       WHERE member.space_id = $1 AND member.role <> 'owner' AND (member.status = 'invited' OR (member.status = 'active'
         AND NOT EXISTS (SELECT 1 FROM quadra_space_member_keys AS key WHERE key.member_id = member.id AND key.version = $2)))
       RETURNING member.id`,
      [space.id, space.key_version],
    );
    for (const row of rows) await client.query('DELETE FROM quadra_space_credentials WHERE member_id = $1', [row.id]);
  }

  /**
   * Hands ownership to another member that already has the space key. The previous owner becomes an editor; pending
   * invitations (whose secrets only the previous owner holds) are cancelled; the new owner receives the members'
   * public keys, proven with the current space key, and must rotate the key before anything else.
   */
  transfer(value: string, input: { memberId?: unknown; handoff?: unknown; identitySignature?: unknown }) {
    const id = uuidOf(input.memberId);
    const handoff = envelope(input.handoff);
    const statement = hex(input.identitySignature, signature, 'invalid_signature');
    return this.withOwner(value, async (client, space, owner) => {
      if (id === owner.id) throw new SyncError(400, 'invalid_member');
      const [target] = (await client.query<Member>('SELECT signing_key FROM quadra_space_members WHERE id = $1 AND space_id = $2', [id, space.id])).rows;
      if (!target?.signing_key) throw new SyncError(404, 'member_not_found');
      // The previous owner signs the new owner's identity; members accept it only through that signature.
      const chain = [...space.owner_chain, { epoch: space.owner_chain.length, memberId: id, identity: target.signing_key, signature: statement }];
      const { rowCount } = await client.query(
        `UPDATE quadra_space_members SET role = 'owner', owner_handoff = $3 WHERE id = $1 AND space_id = $2 AND status = 'active'
         AND EXISTS (SELECT 1 FROM quadra_space_member_keys WHERE member_id = $1 AND version = $4)`,
        [id, space.id, handoff, space.key_version],
      );
      if (!rowCount) throw new SyncError(404, 'member_not_found');
      await client.query("UPDATE quadra_space_members SET role = 'editor', owner_handoff = NULL WHERE id = $1", [owner.id]);
      await this.dropPending(client, space);
      // The previous owner's devices keep editor access only; the space no longer belongs to its personal archive.
      await client.query(
        "UPDATE quadra_spaces SET owner_archive = NULL, owner_vault = NULL, rotation_required = 'transfer', owner_chain = $2 WHERE id = $1",
        [space.id, JSON.stringify(chain)],
      );
      return { memberId: id };
    });
  }

  /**
   * A new space key, proven with the previous one, sealed to the public key of every member that keeps access; the
   * copy is sealed with it. With `memberId` the member (or invitation) is revoked in the same transaction. With
   * `publicKey` the owner also replaces its own key pair (after an owner device was lost) and pending members end.
   */
  rotate(value: string, input: {
    id?: unknown; memberId?: unknown; expected?: unknown; keyVersion?: unknown; envelope?: unknown; signature?: unknown; epoch?: unknown; keys?: unknown;
    publicKey?: unknown; identity?: unknown; identitySignature?: unknown;
  }) {
    if (typeof input.id !== 'string' || !validId(input.id)) throw new SyncError(400, 'invalid_operation_id');
    const target = input.memberId === undefined || input.memberId === null ? null : uuidOf(input.memberId);
    const expected = revision(input.expected);
    const keyVersion = revision(input.keyVersion);
    const sealed = envelope(input.envelope);
    const rotationSignature = hex(input.signature, signature, 'invalid_rotation');
    const epoch = revision(input.epoch);
    const ownerPublic = input.publicKey === undefined || input.publicKey === null ? null : hex(input.publicKey, publicKey, 'invalid_public_key');
    const ownerIdentity = ownerPublic ? hex(input.identity, publicKey, 'invalid_public_key') : null;
    const identitySignature = ownerPublic ? hex(input.identitySignature, signature, 'invalid_signature') : null;
    if (!Array.isArray(input.keys) || input.keys.length > 200) throw new SyncError(400, 'invalid_space_keys');
    const keys = new Map<string, SyncEnvelope>();
    for (const item of input.keys as unknown[]) {
      const entry = item as { memberId?: unknown; key?: unknown } | null;
      const id = uuidOf(entry?.memberId);
      if (keys.has(id) || id === target) throw new SyncError(400, 'invalid_space_keys');
      keys.set(id, envelope(entry?.key));
    }
    const command = { target, expected, keyVersion, envelope: sealed, signature: rotationSignature, epoch, ownerPublic, ownerIdentity, identitySignature,
      keys: [...keys].sort(([a], [b]) => a.localeCompare(b)) };
    return this.withOwner(value, async (client, space, owner) => {
      const previous = await this.receipt(client, owner.id, input.id as string, command);
      if (previous) return previous;
      if (expected !== space.revision) throw new SyncError(409, 'archive_changed');
      if (keyVersion !== space.key_version + 1) throw new SyncError(409, 'space_key_changed');
      if (space.rotation_required === 'device' && !ownerPublic) throw new SyncError(409, 'owner_key_rotation_required');
      // A new owner identity (after a lost owner device) is a new link of the chain, signed by the previous identity.
      const chain = ownerIdentity
        ? [...space.owner_chain, { epoch: space.owner_chain.length, memberId: owner.id, identity: ownerIdentity, signature: identitySignature }]
        : space.owner_chain;
      if (epoch !== chain.length - 1) throw new SyncError(409, 'owner_identity_changed');
      if (target) {
        const [subject] = (await client.query<Member>(
          'SELECT id, role, status FROM quadra_space_members WHERE id = $1 AND space_id = $2', [target, space.id],
        )).rows;
        if (!subject || subject.role === 'owner' || subject.status === 'revoked') throw new SyncError(404, 'member_not_found');
        await client.query(
          "UPDATE quadra_space_members SET status = 'revoked', public_key = NULL, registration_proof = NULL WHERE id = $1", [target],
        );
        await client.query('DELETE FROM quadra_space_credentials WHERE member_id = $1', [target]);
        await client.query('DELETE FROM quadra_space_operations WHERE member_id = $1', [target]);
      }
      if (ownerPublic) {
        await this.dropPending(client, space);
        await client.query('UPDATE quadra_space_members SET public_key = $2, signing_key = $3 WHERE id = $1', [owner.id, ownerPublic, ownerIdentity]);
      }
      // Every member that holds the current key and keeps access gets the new one; nobody else.
      const { rows } = await client.query<{ id: string }>(
        `SELECT member.id FROM quadra_space_members AS member WHERE member.space_id = $1 AND member.status = 'active'
         AND EXISTS (SELECT 1 FROM quadra_space_member_keys AS key WHERE key.member_id = member.id AND key.version = $2)`,
        [space.id, space.key_version],
      );
      const required = new Set(rows.map(row => row.id));
      if (required.size !== keys.size || [...keys.keys()].some(id => !required.has(id))) throw new SyncError(409, 'space_members_changed');
      for (const [id, key] of keys) {
        await client.query('INSERT INTO quadra_space_member_keys (member_id, version, envelope) VALUES ($1, $2, $3)', [id, keyVersion, key]);
      }
      await client.query('INSERT INTO quadra_space_key_proofs (space_id, version, epoch, signature) VALUES ($1, $2, $3, $4)',
        [space.id, keyVersion, epoch, rotationSignature]);
      const receipt = { revision: space.revision + 1 };
      await client.query(
        'UPDATE quadra_spaces SET revision = $2, key_version = $3, envelope = $4, rotation_required = NULL, owner_chain = $5 WHERE id = $1',
        [space.id, receipt.revision, keyVersion, sealed, JSON.stringify(chain)],
      );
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
    await this.personalDevicesRevoked(client);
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

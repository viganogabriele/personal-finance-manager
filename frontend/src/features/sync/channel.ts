import { parseSyncEnvelope } from '../../domain/ledger/sync-envelope.ts';
import type { SyncEnvelope } from '../../domain/ledger/sync-envelope.ts';
import type { SealedSnapshot, SealedWrite } from '../local-ledger/sync-encryption.ts';

export class SyncHttpError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export function endpointOrigin(value: string) {
  const url = new URL(value.trim());
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))
      || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('Use an HTTPS origin, or HTTP on localhost');
  }
  return url.origin;
}

export type DeviceInfo = { id: string; createdAt: string; revoked: boolean; canManage: boolean };
export type FamilyMember = { id: string; label: string; status: 'invited' | 'active' | 'expired' | 'revoked'; expiresAt: string };
export type FamilyInvitation = { code: string; expiresAt: string };
export type SealedRotation = SealedWrite & { recovery: SyncEnvelope };

/** P8-01: a member of a shared space as the server knows it (roles are enforced there). */
export type SpaceMemberInfo = { id: string; role: 'owner' | 'editor' | 'viewer'; status: 'invited' | 'active' | 'revoked' | 'expired'; granted?: boolean };
export type SpaceSnapshot = {
  id: string;
  revision: number;
  keyVersion: number;
  envelope: SyncEnvelope;
  memberId: string;
  role: SpaceMemberInfo['role'];
  /** The space key of every version this member was given, sealed to its public key. */
  keys: { version: number; envelope: SyncEnvelope; grantProof: string | null }[];
  /** For each key version after the first: the owner identity's signature, and that identity's epoch. */
  proofs: Record<string, { epoch: number; signature: string }>;
  /** The owner identities, each one signed by the previous. */
  ownerChain: { epoch: number; memberId: string; identity: string; signature: string | null }[];
  /** An owner device was revoked and the key has not changed yet: only the owner writes. */
  rotationPending: boolean;
  members: SpaceMemberInfo[];
  /** Owner only. */
  anchored?: boolean;
  handoff?: SyncEnvelope | null;
  rotationRequired?: 'transfer' | 'device' | null;
  pending?: { memberId: string; publicKey: string; signingKey: string; proof: string; expiresAt: string | null }[];
  publicKeys?: Record<string, string>;
};
const roles = ['owner', 'editor', 'viewer'];
const statuses = ['invited', 'active', 'revoked', 'expired'];
const hex64 = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

function parseSpaceSnapshot(value: SpaceSnapshot): SpaceSnapshot {
  if (typeof value.id !== 'string' || typeof value.memberId !== 'string' || !roles.includes(value.role)
      || !Number.isSafeInteger(value.revision) || value.revision < 0 || !Number.isSafeInteger(value.keyVersion) || value.keyVersion < 1
      || !Array.isArray(value.members) || value.members.some(member => typeof member?.id !== 'string'
        || !roles.includes(member.role) || !statuses.includes(member.status))
      || !Array.isArray(value.keys) || value.keys.some(key => !Number.isSafeInteger(key?.version))
      || !value.proofs || typeof value.proofs !== 'object' || !Array.isArray(value.ownerChain)) {
    throw new Error('Invalid space snapshot');
  }
  return {
    id: value.id, revision: value.revision, keyVersion: value.keyVersion, envelope: parseSyncEnvelope(value.envelope),
    memberId: value.memberId, role: value.role,
    keys: value.keys.map(key => ({ version: key.version, envelope: parseSyncEnvelope(key.envelope), grantProof: hex64(key.grantProof) ? key.grantProof : null })),
    proofs: Object.fromEntries(Object.entries(value.proofs).filter(([, proof]) => Number.isSafeInteger(proof?.epoch) && typeof proof?.signature === 'string')
      .map(([version, proof]) => [version, { epoch: proof.epoch, signature: proof.signature }])),
    ownerChain: value.ownerChain.filter(entry => Number.isSafeInteger(entry?.epoch) && typeof entry.memberId === 'string' && hex64(entry.identity))
      .map(({ epoch, memberId, identity, signature }) => ({ epoch, memberId, identity, signature: typeof signature === 'string' ? signature : null })),
    rotationPending: value.rotationPending === true,
    members: value.members.map(({ id, role, status, granted }) => ({ id, role, status, granted: granted === true })),
    ...(value.role === 'owner' ? {
      anchored: value.anchored === true, handoff: value.handoff ? parseSyncEnvelope(value.handoff) : null,
      rotationRequired: value.rotationRequired === 'transfer' || value.rotationRequired === 'device' ? value.rotationRequired : null,
      pending: (value.pending ?? []).filter(item => typeof item?.memberId === 'string' && hex64(item.publicKey) && hex64(item.signingKey) && hex64(item.proof))
        .map(item => ({ ...item, expiresAt: typeof item.expiresAt === 'string' ? item.expiresAt : null })),
      publicKeys: Object.fromEntries(Object.entries(value.publicKeys ?? {}).filter(([, key]) => hex64(key))),
    } : {}),
  };
}

export function syncChannel(origin: string, token: string, request: typeof fetch = fetch) {
  const endpoint = endpointOrigin(origin);
  async function send<T>(path: string, body?: unknown, authenticated = true): Promise<T> {
    const headers: Record<string, string> = {};
    if (authenticated) {
      if (!/^[\w-]{43}$/.test(token)) throw new Error('Invalid device token');
      headers.Authorization = `Bearer ${token}`;
    }
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await request(endpoint + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: controller.signal,
      });
      if (response.redirected || (response.url && new URL(response.url).origin !== endpoint)) throw new Error('Unexpected redirect');
      if (!response.ok) {
        const error = await response.json().catch(() => undefined) as { code?: string } | undefined;
        throw new SyncHttpError(response.status, error?.code ?? 'sync_unavailable');
      }
      return await response.json() as T;
    } finally {
      clearTimeout(timeout);
    }
  }

  return {
    async pull(): Promise<SealedSnapshot> {
      const result = await send<SealedSnapshot>('/sealed');
      if (typeof result.id !== 'string' || !Number.isSafeInteger(result.revision) || result.revision < 0) {
        throw new Error('Invalid server revision');
      }
      return { id: result.id, revision: result.revision, envelope: parseSyncEnvelope(result.envelope), recovery: parseSyncEnvelope(result.recovery) };
    },
    push: (write: SealedWrite) => send<{ revision: number }>('/sealed', write),
    rotate: (write: SealedRotation) => send<{ revision: number }>('/sealed/rotate', write),
    deleteCopy: (expected: number) => send<{ deleted: true }>('/sealed/delete', { expected }),
    devices: () => send<{ currentDeviceId: string; devices: DeviceInfo[] }>('/sealed/devices'),
    invitation: () => send<{ code: string; expiresAt: string }>('/sealed/devices/pairing', {}),
    claim: (code: string, clientToken: string) =>
      send<{ id: string; archiveId: string }>('/sealed/devices/claim', { code, token: clientToken }, false),
    revoke: (id: string) => send<{ id: string; revoked: true }>('/sealed/devices/revoke', { id }),
    family: () => send<{ members: FamilyMember[] }>('/sealed/family'),
    inviteFamily: (label: string) => send<FamilyInvitation>('/sealed/family/invite', { label }),
    claimFamily: (clientToken: string, provisioning: { id: string; envelope: SyncEnvelope; recovery: SyncEnvelope }) =>
      send<{ archiveId: string }>('/sealed/family/claim', { ...provisioning, token: clientToken }),
    revokeFamily: (id: string) => send<{ revoked: true }>('/sealed/family/revoke', { id }),
    // P8-01 · Shared spaces. `token` is the personal device credential for createSpace, the member credential otherwise.
    createSpace: (input: { id: string; memberId: string; token: string; publicKey: string; signingKey: string; envelope: SyncEnvelope; key: SyncEnvelope; vault: SyncEnvelope }) =>
      send<{ spaceId: string; memberId: string; revision: number }>('/sealed/spaces/create', input),
    ownedSpaces: () => send<{ spaces: { id: string; memberId: string; vault: SyncEnvelope | null; rotationRequired: 'transfer' | 'device' | null }[] }>('/sealed/spaces/owned'),
    linkOwnerDevice: (input: { spaceId: string; token: string }) => send<{ memberId: string }>('/sealed/spaces/owner-link', input),
    saveOwnerVault: (input: { spaceId: string; vault: SyncEnvelope }) => send<{ saved: true }>('/sealed/spaces/vault', input),
    anchorSpace: (input: { token: string; vault: SyncEnvelope }) => send<{ spaceId: string }>('/sealed/spaces/anchor', input),
    peekSpace: (input: { claim: string }) => send<{ spaceId: string; memberId: string; expiresAt: string }>('/sealed/spaces/peek', input, false),
    claimSpace: (input: { claim: string; token: string; publicKey: string; signingKey: string; proof: string }) =>
      send<{ spaceId: string; memberId: string; role: SpaceMemberInfo['role'] }>('/sealed/spaces/claim', input, false),
    ackSpace: (input: { handoff: true }) => send<{ acknowledged: true }>('/sealed/space/ack', input),
    transferSpace: (input: { memberId: string; handoff: SyncEnvelope; identitySignature: string }) => send<{ memberId: string }>('/sealed/space/transfer', input),
    pullSpace: async () => parseSpaceSnapshot(await send<SpaceSnapshot>('/sealed/space')),
    pushSpace: (write: SealedWrite) => send<{ revision: number }>('/sealed/space', write),
    inviteToSpace: (input: { memberId: string; role: 'editor' | 'viewer'; claim: string }) =>
      send<{ memberId: string; expiresAt: string }>('/sealed/space/invite', input),
    grantSpace: (input: { memberId: string; keyVersion: number; key: SyncEnvelope; proof: string }) =>
      send<{ memberId: string }>('/sealed/space/grant', input),
    setSpaceRole: (input: { memberId: string; role: 'editor' | 'viewer' }) =>
      send<{ memberId: string; role: string }>('/sealed/space/role', input),
    rotateSpace: (input: { id: string; memberId?: string; expected: number; keyVersion: number; envelope: SyncEnvelope; signature: string; epoch: number;
      keys: { memberId: string; key: SyncEnvelope }[]; publicKey?: string; identity?: string; identitySignature?: string }) => send<{ revision: number }>('/sealed/space/rotate', input),
  };
}

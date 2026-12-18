import { hexToBytes } from '@noble/hashes/utils.js';

import { getLocalArchive } from '../local-ledger/database';
import type { LedgerArchive } from '../local-ledger/archive';
import { getProfile } from '../demo/profile';
import { runSyncOperation, syncRandomness } from '../sync/automatic';
import { endpointOrigin, syncChannel, SyncHttpError } from '../sync/channel';
import type { SpaceSnapshot } from '../sync/channel';
import { encodeDeviceToken } from '../sync/device-token';
import { readConnection } from '../sync/session';
import type { SyncConnection } from '../sync/session';
import {
  mergeOwnerSecrets, openOwnerVault, prepareOwnershipTransfer, prepareSpaceClaim, prepareSpaceCreation, prepareSpaceInvitation, rotateSpaceKey, sealOwnerVault,
  MissingMemberKeyError, OwnerKeysMissingError, SpaceAlreadyJoinedError, SpaceAwaitingError, SpaceConflictError, SpaceRevokedError, SpaceRotationPendingError, syncSpace, UnverifiedSpaceKeyError, vaultOf, deriveSpaceInvitation,
} from '../sync/shared-space';
import { signingPublicKeyOf } from '../sync/space-crypto';
import type { OwnerVault, SpaceSyncOptions, SpaceTransport } from '../sync/shared-space';
import type { SpaceLink } from '../sync/space-link';

/** P8-01 · What the Spaces screen and the automatic sync do with the server. Every step runs in the sync queue. */

type Linked = SpaceLink & { origin: string; token: string };

async function archive(): Promise<LedgerArchive> {
  const local = await getLocalArchive();
  if (!local) throw new Error('Local archive unavailable');
  return local;
}

async function linkOf(local: LedgerArchive, spaceId: string) {
  const link = (await local.spaceLinks()).find(item => item.spaceId === spaceId);
  if (!link?.origin || !link.token) throw new Error('This device is not linked to the space');
  return link as Linked;
}

function transport(link: { origin: string; token: string }) {
  const channel = syncChannel(link.origin, link.token);
  return {
    channel,
    transport: {
      pull: channel.pullSpace, push: channel.pushSpace, ack: channel.ackSpace, grant: channel.grantSpace, rotate: channel.rotateSpace,
    } satisfies SpaceTransport,
  };
}

export class SyncConnectionRequiredError extends Error {
  constructor() { super('Connect encrypted sync before this operation'); }
}

/** The member was revoked and the space key rotated, but sending the new invitation failed. */
export class SpaceReinviteFailedError extends Error {
  constructor() { super('Member revoked, but the new invitation could not be created'); }
}

const sorted = (value: Record<string, unknown> | undefined) => JSON.stringify(Object.entries(value ?? {}).sort(([a], [b]) => a.localeCompare(b)));
const sameVault = (a: OwnerVault, b: OwnerVault) => a.memberId === b.memberId && a.memberKey === b.memberKey && a.signingKey === b.signingKey
  && JSON.stringify(a.spaceKey ?? null) === JSON.stringify(b.spaceKey ?? null) && JSON.stringify(a.ownerChain ?? null) === JSON.stringify(b.ownerChain ?? null)
  && sorted(a.members) === sorted(b.members) && sorted(a.invites) === sorted(b.invites);

async function saveVaultFor(local: LedgerArchive, connection: SyncConnection, spaceId: string) {
  const link = (await local.spaceLinks()).find(item => item.spaceId === spaceId);
  const vault = link && vaultOf(link);
  if (!vault) return;
  const archiveKey = hexToBytes(connection.keyHex);
  try {
    await syncChannel(connection.origin, connection.token)
      .saveOwnerVault({ spaceId, vault: sealOwnerVault(vault, archiveKey, syncRandomness.random(12), spaceId) });
  } finally { archiveKey.fill(0); }
}

/**
 * The owner's secrets of every space owned by this personal archive, on this device: they come from the sealed vault
 * on the server (another of the owner's devices put them there) or from this device's link, and each device gets its
 * own owner credential, bound to its personal device. The vault is rewritten when it is missing or out of date. When
 * an owner device was revoked, the space gets a new key and the owner a new key pair. After a hand-over the new owner
 * ties the space to its personal archive in the same way.
 */
async function ensureOwnerAccess(local: LedgerArchive, connection: SyncConnection) {
  const archiveKey = hexToBytes(connection.keyHex);
  const personal = syncChannel(connection.origin, connection.token);
  try {
    const links = await local.spaceLinks();
    const { spaces } = await personal.ownedSpaces();
    for (const owned of spaces) {
      try {
        await ensureOwnedSpace(local, connection, personal, archiveKey, links, owned);
      } catch (error) {
        // Shown on the space; retried at the next run.
        await local.patchSpaceLinkState(owned.id, { lastError: problemCode(error) }).catch(() => undefined);
      }
    }
    // A space handed over to this device's member and not yet tied to a personal archive.
    for (const link of links) {
      if (spaces.some(space => space.id === link.spaceId) || !link.state.members || !link.token || link.origin !== connection.origin) continue;
      const vault = vaultOf(link);
      if (!vault) continue;
      try {
        const server = await syncChannel(link.origin, link.token).pullSpace();
        if (server.role !== 'owner' || server.anchored) continue;
        await personal.anchorSpace({ token: link.token, vault: sealOwnerVault(vault, archiveKey, syncRandomness.random(12), link.spaceId) });
      } catch {
        // Retried at the next run.
      }
    }
  } finally { archiveKey.fill(0); }
}

type Owned = { id: string; memberId: string; vault: SpaceSnapshot['envelope'] | null; rotationRequired: 'transfer' | 'device' | null };

async function ensureOwnedSpace(local: LedgerArchive, connection: SyncConnection, personal: ReturnType<typeof syncChannel>, archiveKey: Uint8Array,
  links: SpaceLink[], owned: Owned) {
  const link = links.find(item => item.spaceId === owned.id);
  let vault: OwnerVault | null = null;
  if (owned.vault) {
    try { vault = openOwnerVault(owned.vault, archiveKey, owned.id); } catch { vault = null; }
  }
  const kept = link && link.memberId === owned.memberId ? vaultOf(link) : null;
  const candidates = [vault?.memberId === owned.memberId ? vault : null, kept].filter((item): item is OwnerVault => !!item);
  if (candidates.length === 0) return;
  // A credential the server refused shows up as a revoked link (the space sync marks it): only then a new one.
  let token = link && link.origin === connection.origin && link.memberId === owned.memberId && link.state.problem !== 'revoked' ? link.token : null;
  let server: SpaceSnapshot | null = null;
  // The space is read here only when the copies disagree on the owner key; otherwise the space sync reads it once.
  const disagree = new Set(candidates.map(item => item.memberKey)).size > 1;
  if (token && disagree) {
    try {
      server = await syncChannel(connection.origin, token).pullSpace();
    } catch (error) {
      if (!(error instanceof SyncHttpError && error.status === 401)) throw error;
      token = null;
    }
  }
  if (!token) {
    token = encodeDeviceToken(syncRandomness.random(32));
    await personal.linkOwnerDevice({ spaceId: owned.id, token });
    server = await syncChannel(connection.origin, token).pullSpace();
  }
  const wanted = mergeOwnerSecrets(candidates, server?.publicKeys?.[owned.memberId]);
  const prevError = link?.state.lastError ?? null;
  const resolvedError = prevError === 'vault_unsaved'
    || (prevError?.startsWith('missing_key:') && Boolean(wanted.members[prevError.slice('missing_key:'.length)]))
    || (prevError === 'owner_keys_missing' && Boolean(wanted.signingKey && wanted.ownerChain
      && signingPublicKeyOf(hexToBytes(wanted.signingKey)) === wanted.ownerChain.identity));
  if (!link || link.token !== token || !kept || !sameVault(kept, wanted)) {
    await local.saveSpaceLink({
      spaceId: owned.id, memberId: owned.memberId, origin: connection.origin, token, memberKey: wanted.memberKey,
      state: {
        ...(link && link.memberId === owned.memberId ? link.state : { revision: 0, base: null, attempt: null }),
        spaceKey: wanted.spaceKey, signingKey: wanted.signingKey, ownerChain: wanted.ownerChain,
        members: wanted.members, invites: wanted.invites, problem: null,
        ...(resolvedError && prevError !== 'vault_unsaved' ? { lastError: null } : {}),
      },
    });
  }
  if (!vault || !sameVault(vault, wanted)) {
    await personal.saveOwnerVault({ spaceId: owned.id, vault: sealOwnerVault(wanted, archiveKey, syncRandomness.random(12), owned.id) });
  }
  if (resolvedError) {
    await local.patchSpaceLinkState(owned.id, { lastError: null });
  }
  if (owned.rotationRequired === 'device') {
    // A device that could act as owner was revoked: the sync records the request (even if it stops on a conflict),
    // then a new space key and new owner keys; the vault follows.
    await rotateAfterDeviceLoss(local, connection, { origin: connection.origin, token }, owned.id);
  }
}

/**
 * The rotation after a lost owner device, once the space is in sync. A conflict waits for the member's choice (the
 * screen shows both the conflict and the key to update); any other error goes up so it is shown.
 */
async function rotateAfterDeviceLoss(local: LedgerArchive, connection: SyncConnection, link: { origin: string; token: string }, spaceId: string) {
  const { transport: remote } = transport(link);
  try {
    await syncSpace(local, remote, spaceId, syncRandomness);
  } catch (error) {
    if (error instanceof SpaceConflictError) return false;
    throw error;
  }
  await rotateSpaceKey(local, remote, spaceId, syncRandomness, { replaceOwnerKey: true });
  await saveVaultFor(local, connection, spaceId);
  return true;
}

/**
 * P6-07: after the personal keys change, every owner vault is sealed again with the new archive key. A vault that
 * fails does not stop the others; the failures are returned so the rotation page can show them and retry.
 */
export async function resealOwnerVaults(connection: SyncConnection, nextKey: Uint8Array) {
  const previous = hexToBytes(connection.keyHex);
  const failed: string[] = [];
  try {
    const personal = syncChannel(connection.origin, connection.token);
    for (const owned of (await personal.ownedSpaces()).spaces) {
      if (!owned.vault) continue;
      try {
        let vault: OwnerVault;
        try {
          vault = openOwnerVault(owned.vault, previous, owned.id);
        } catch {
          // Already sealed with the new key (a retry).
          openOwnerVault(owned.vault, nextKey, owned.id);
          continue;
        }
        await personal.saveOwnerVault({ spaceId: owned.id, vault: sealOwnerVault(vault, nextKey, syncRandomness.random(12), owned.id) });
      } catch {
        failed.push(owned.id);
      }
    }
  } finally { previous.fill(0); }
  return { failed };
}

/** Creates a space on the server of this device's encrypted sync; this device becomes its owner. */
export function createSharedSpace(name: string, ownerLabel: string) {
  return runSyncOperation(async () => {
    const connection = await readConnection();
    if (!connection) throw new SyncConnectionRequiredError();
    const local = await archive();
    const createdAt = new Date().toISOString();
    const archiveKey = hexToBytes(connection.keyHex);
    try {
      const { request, link } = prepareSpaceCreation({ name, ownerLabel, origin: connection.origin, createdAt, archiveKey }, syncRandomness);
      await syncChannel(connection.origin, connection.token).createSpace(request);
      await local.createLinkedSpace({ space: { id: link.spaceId, name, createdAt }, owner: { label: ownerLabel }, link });
      return link.spaceId;
    } finally { archiveKey.fill(0); }
  });
}

/** Syncs one space; after a conflict, `resolve` says which version of the conflicting rows to keep. */
export function syncSharedSpace(spaceId: string, options: SpaceSyncOptions = {}) {
  return runSyncOperation(async () => {
    const local = await archive();
    const link = await linkOf(local, spaceId);
    const result = await syncSpace(local, transport(link).transport, spaceId, syncRandomness, options);
    // A key change asked for while a conflict was open runs as soon as the space is in sync again.
    if (result.role === 'owner' && result.rotationRequired === 'device') {
      const connection = await readConnection().catch(() => null);
      if (!connection) throw new SyncConnectionRequiredError();
      await remembering(local, spaceId, () => rotateAfterDeviceLoss(local, connection, link, spaceId));
    }
    return result;
  });
}

/** Background sync of every linked space. Failures are recorded on the space, so its screen can show them. */
export function syncAllSharedSpaces() {
  return runSyncOperation(async () => {
    if (getProfile() === 'demo') return;
    const local = await archive();
    const connection = await readConnection().catch(() => null);
    // Per-space failures are recorded on the space; a server that cannot be reached is retried at the next run.
    if (connection) await ensureOwnerAccess(local, connection).catch(() => undefined);
    for (const link of await local.spaceLinks()) {
      if (!link.origin || !link.token || link.state.problem === 'revoked' || link.state.conflict) continue;
      try {
        await syncSpace(local, transport(link as Linked).transport, link.spaceId, syncRandomness);
      } catch (error) {
        if (error instanceof SpaceRevokedError || error instanceof SpaceConflictError || error instanceof SpaceAwaitingError
          || error instanceof SpaceRotationPendingError) continue;
        await local.patchSpaceLinkState(link.spaceId, { lastError: problemCode(error) });
      }
    }
  });
}

/**
 * After the owner secrets change (invitation, grant, rotation): the owner vault follows, when the personal sync is
 * open. A failure is recorded on the space (and shown); the next background run writes the vault again.
 */
async function saveVault(local: LedgerArchive, spaceId: string) {
  const connection = await readConnection().catch(() => null);
  if (!connection) return;
  try {
    await saveVaultFor(local, connection, spaceId);
    const current = (await local.spaceLinks()).find(item => item.spaceId === spaceId);
    if (current?.state.lastError === 'vault_unsaved') await local.patchSpaceLinkState(spaceId, { lastError: null });
  } catch {
    await local.patchSpaceLinkState(spaceId, { lastError: 'vault_unsaved' });
  }
}

/** What the space screen shows for an error that stopped a background step. */
function problemCode(error: unknown) {
  if (error instanceof MissingMemberKeyError) return `missing_key:${error.memberId ?? ''}`;
  if (error instanceof OwnerKeysMissingError) return 'owner_keys_missing';
  if (error instanceof UnverifiedSpaceKeyError) return 'unverified_key';
  if (error instanceof SyncHttpError) return error.code;
  return 'unavailable';
}

/** Records a missing member key on the space before passing the error on, so the screen can name the member. */
async function remembering<T>(local: LedgerArchive, spaceId: string, work: () => Promise<T>) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof MissingMemberKeyError || error instanceof OwnerKeysMissingError) {
      await local.patchSpaceLinkState(spaceId, { lastError: problemCode(error) }).catch(() => undefined);
    }
    throw error;
  }
}

/** The owner invites someone: returns the code to hand over, with the server address. */
export function inviteToSharedSpace(spaceId: string, label: string, role: 'editor' | 'viewer') {
  return runSyncOperation(async () => {
    const local = await archive();
    const link = await linkOf(local, spaceId);
    const { channel, transport: remote } = transport(link);
    await syncSpace(local, remote, spaceId, syncRandomness);
    const invitation = prepareSpaceInvitation(syncRandomness);
    // The invitation secret is stored before the server knows the invitation: a lost response cannot lose it.
    const current = await linkOf(local, spaceId);
    await local.patchSpaceLinkState(spaceId, { invites: { ...current.state.invites, [invitation.memberId]: invitation.auth } });
    const { expiresAt } = await channel.inviteToSpace({ memberId: invitation.memberId, claim: invitation.claim, role });
    await local.saveSpaceMember({ spaceId, memberId: invitation.memberId, label, role, status: 'invited' });
    await syncSpace(local, remote, spaceId, syncRandomness);
    await saveVault(local, spaceId);
    return { code: invitation.code, origin: link.origin, expiresAt };
  });
}

export function changeSpaceRole(spaceId: string, memberId: string, role: 'editor' | 'viewer') {
  return runSyncOperation(async () => {
    const local = await archive();
    const { channel, transport: remote } = transport(await linkOf(local, spaceId));
    await channel.setSpaceRole({ memberId, role });
    await syncSpace(local, remote, spaceId, syncRandomness);
  });
}

/**
 * Hands the space over to another member that has the space key. Pending invitations end (their secrets stay with
 * this device); the new owner gets the checked public keys and rotates the space key at its next sync.
 */
/**
 * The way out when this device lacks a member's public key: revoke the member (the new key goes to everyone else) and
 * invite the same person again with the same role. Returns the new invitation.
 */
export async function revokeAndReinvite(spaceId: string, memberId: string, label: string, role: 'editor' | 'viewer') {
  await revokeSpaceMember(spaceId, memberId);
  try {
    return await inviteToSharedSpace(spaceId, label, role);
  } catch {
    throw new SpaceReinviteFailedError();
  }
}

export function transferSpaceOwnership(spaceId: string, memberId: string) {
  return runSyncOperation(async () => {
    const local = await archive();
    const link = await linkOf(local, spaceId);
    const { channel, transport: remote } = transport(link);
    await syncSpace(local, remote, spaceId, syncRandomness);
    const handover = await remembering(local, spaceId, async () => prepareOwnershipTransfer(await linkOf(local, spaceId), memberId, syncRandomness));
    await channel.transferSpace(handover);
    // This device is an editor now: it forgets the owner's bookkeeping.
    await local.patchSpaceLinkState(spaceId, { members: undefined, invites: undefined, pendingOwnerKey: undefined });
    await syncSpace(local, remote, spaceId, syncRandomness);
  });
}

/** Revokes a member and rotates the space key in the same server transaction. */
export function revokeSpaceMember(spaceId: string, memberId: string) {
  return runSyncOperation(async () => {
    const local = await archive();
    const { transport: remote } = transport(await linkOf(local, spaceId));
    const synced = await syncSpace(local, remote, spaceId, syncRandomness);
    await remembering(local, spaceId, () => rotateSpaceKey(local, remote, spaceId, syncRandomness, {
      revoke: memberId,
      replaceOwnerKey: synced.rotationRequired === 'device',
    }));
    await local.patchSpaceLinkState(spaceId, { lastError: null });
    await saveVault(local, spaceId);
  });
}

/**
 * Accepts an invitation: checks which space it leads to (refusing a space this device is already in), stores a fresh
 * key pair and credential, registers them with a proof made with the invitation secret, then stores the link. The
 * space key arrives once the owner checked the proof.
 */
export function joinSharedSpace(origin: string, code: string) {
  return runSyncOperation(async () => {
    const endpoint = endpointOrigin(origin);
    const invite = code.trim();
    const { claim } = deriveSpaceInvitation(invite);
    const local = await archive();
    let pending = await local.pendingSpaceClaim(claim);
    if (!pending) {
      const peeked = await syncChannel(endpoint, '').peekSpace({ claim });
      if ((await local.spaceLinks()).some(item => item.spaceId === peeked.spaceId)) throw new SpaceAlreadyJoinedError();
      const prepared = prepareSpaceClaim(invite, peeked, syncRandomness);
      await local.savePendingSpaceClaim(claim, { token: encodeDeviceToken(syncRandomness.random(32)), memberKey: prepared.memberKey,
        origin: endpoint, inviteAuth: prepared.inviteAuth, publicKey: prepared.publicKey, proof: prepared.proof,
        signingKey: prepared.signingKey, signingPrivateKey: prepared.signingPrivateKey });
      pending = await local.pendingSpaceClaim(claim);
      if (!pending) throw new Error('Pending claim unavailable');
    }
    let joined: Awaited<ReturnType<ReturnType<typeof syncChannel>['claimSpace']>>;
    try {
      joined = await syncChannel(pending.origin, pending.token).claimSpace({ claim, token: pending.token, publicKey: pending.publicKey,
        signingKey: pending.signingKey, proof: pending.proof });
    } catch (error) {
      // Expired, used or revoked for good: the stored keys of this attempt are deleted.
      if (error instanceof SyncHttpError && error.code === 'invalid_space_invite') await local.removePendingSpaceClaim(claim);
      throw error;
    }
    if ((await local.spaceLinks()).some(item => item.spaceId === joined.spaceId)) throw new SpaceAlreadyJoinedError();
    await local.completeSpaceClaim(claim, { spaceId: joined.spaceId, memberId: joined.memberId, origin: pending.origin, token: pending.token,
      memberKey: pending.memberKey, state: { revision: 0, base: null, attempt: null, problem: null, inviteAuth: pending.inviteAuth, awaiting: true,
        signingKey: pending.signingPrivateKey } });
    await syncSpace(local, transport({ origin: pending.origin, token: pending.token }).transport, joined.spaceId, syncRandomness)
      .catch(error => { if (!(error instanceof SpaceAwaitingError)) throw error; });
    return joined.spaceId;
  });
}

/** Moves an account into a space (or back to Personale) and, on a linked device, sends the change at once. */
export function moveAccountToSpace(accountId: string, spaceId: string | null, previousSpaceId: string | null) {
  return runSyncOperation(async () => {
    const local = await archive();
    await local.assignAccountSpace(accountId, spaceId);
    const links = await local.spaceLinks();
    for (const id of new Set([spaceId, previousSpaceId])) {
      const link = links.find(item => item.spaceId === id);
      if (!link?.origin || !link.token) continue;
      await syncSpace(local, transport(link as Linked).transport, link.spaceId, syncRandomness).catch(() => undefined);
    }
  });
}

/** Forgets this device's link to a space (for example after a revocation). The data stays in the archive. */
export function forgetSpaceLink(spaceId: string) {
  return runSyncOperation(async () => (await archive()).removeSpaceLink(spaceId));
}

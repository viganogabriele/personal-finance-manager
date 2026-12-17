import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js';

import { getLocalArchive } from '../local-ledger/database';
import type { LedgerArchive } from '../local-ledger/archive';
import { getProfile } from '../demo/profile';
import { runSyncOperation, syncRandomness } from '../sync/automatic';
import { endpointOrigin, syncChannel, SyncHttpError } from '../sync/channel';
import { encodeDeviceToken } from '../sync/device-token';
import { readConnection } from '../sync/session';
import type { SyncConnection } from '../sync/session';
import {
  applySharedSpaceBackup, deriveSpaceInvitation, openOwnerVault, openSpaceInvitation, prepareOwnershipTransfer, prepareSpaceCreation,
  prepareSpaceInvitation, prepareSpaceRevocation, revokedState, sealOwnerVault, SpaceConflictError, SpaceRevokedError, syncSpace, vaultOf,
} from '../sync/shared-space';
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
  return { channel, transport: { pull: channel.pullSpace, push: channel.pushSpace, ack: channel.ackSpace } satisfies SpaceTransport };
}

export class SyncConnectionRequiredError extends Error {
  constructor() { super('Connect encrypted sync before creating a space'); }
}

const sameVault = (a: OwnerVault, b: OwnerVault) => a.memberId === b.memberId && a.memberKey === b.memberKey
  && JSON.stringify(Object.entries(a.ownerKeys).sort()) === JSON.stringify(Object.entries(b.ownerKeys).sort());

/**
 * The owner's secrets of every space owned by this personal archive, on this device: they come from the sealed vault
 * on the server (another of the owner's devices put them there) or from this device's link, and each device gets its
 * own owner credential, bound to its personal device. The vault is rewritten when it is missing or out of date.
 * After a hand-over the new owner ties the space to its personal archive in the same way.
 */
async function ensureOwnerAccess(local: LedgerArchive, connection: SyncConnection) {
  const archiveKey = hexToBytes(connection.keyHex);
  const personal = syncChannel(connection.origin, connection.token);
  try {
    const links = await local.spaceLinks();
    const { spaces } = await personal.ownedSpaces();
    for (const owned of spaces) {
      const link = links.find(item => item.spaceId === owned.id);
      let vault: OwnerVault | null = null;
      if (owned.vault) {
        try { vault = openOwnerVault(owned.vault, archiveKey, owned.id); } catch { vault = null; }
      }
      const kept = link && link.memberId === owned.memberId ? vaultOf(link) : null;
      const secrets = vault?.memberId === owned.memberId ? vault : kept;
      if (!secrets) continue;
      const wanted: OwnerVault = { memberId: owned.memberId, memberKey: secrets.memberKey, ownerKeys: { ...vault?.ownerKeys, ...kept?.ownerKeys } };
      let token = link && link.origin === connection.origin && link.memberId === owned.memberId ? link.token : null;
      if (token) {
        try {
          await syncChannel(connection.origin, token).pullSpace();
        } catch (error) {
          if (!(error instanceof SyncHttpError && error.status === 401)) throw error;
          token = null;
        }
      }
      if (!token || !link || !kept || !sameVault(kept, wanted)) {
        if (!token) {
          token = encodeDeviceToken(syncRandomness.random(32));
          await personal.linkOwnerDevice({ spaceId: owned.id, token });
        }
        await local.saveSpaceLink({
          spaceId: owned.id, memberId: owned.memberId, origin: connection.origin, token, memberKey: wanted.memberKey,
          state: link && link.memberId === owned.memberId
            ? { ...link.state, ownerKeys: wanted.ownerKeys, problem: null }
            : { revision: 0, base: null, attempt: null, ownerKeys: wanted.ownerKeys, problem: null },
        });
      }
      if (!vault || !sameVault(vault, wanted)) {
        await personal.saveOwnerVault({ spaceId: owned.id, vault: sealOwnerVault(wanted, archiveKey, syncRandomness.random(12), owned.id) });
      }
    }
    // A space handed over to this device's member and not yet tied to a personal archive.
    for (const link of links) {
      if (spaces.some(space => space.id === link.spaceId) || !link.state.ownerKeys || !link.token || link.origin !== connection.origin) continue;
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

/** P6-07: after the personal keys change, the owner vaults are sealed again with the new archive key. */
export async function resealOwnerVaults(connection: SyncConnection, nextKey: Uint8Array) {
  const previous = hexToBytes(connection.keyHex);
  try {
    const personal = syncChannel(connection.origin, connection.token);
    for (const owned of (await personal.ownedSpaces()).spaces) {
      if (!owned.vault) continue;
      const vault = openOwnerVault(owned.vault, previous, owned.id);
      await personal.saveOwnerVault({ spaceId: owned.id, vault: sealOwnerVault(vault, nextKey, syncRandomness.random(12), owned.id) });
    }
  } finally { previous.fill(0); }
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
    return syncSpace(local, transport(await linkOf(local, spaceId)).transport, spaceId, syncRandomness, options);
  });
}

/** Background sync of every linked space. Failures are recorded on the space, so its screen can show them. */
export function syncAllSharedSpaces() {
  return runSyncOperation(async () => {
    if (getProfile() === 'demo') return;
    const local = await archive();
    const connection = await readConnection().catch(() => null);
    if (connection) await ensureOwnerAccess(local, connection).catch(() => undefined);
    for (const link of await local.spaceLinks()) {
      if (!link.origin || !link.token || link.state.problem === 'revoked' || link.state.conflict) continue;
      try {
        await syncSpace(local, transport(link as Linked).transport, link.spaceId, syncRandomness);
      } catch (error) {
        if (error instanceof SpaceRevokedError || error instanceof SpaceConflictError) continue;
        await local.patchSpaceLinkState(link.spaceId, { lastError: error instanceof SyncHttpError ? error.code : 'unavailable' });
      }
    }
  });
}

/** After the owner keys change (invitation, revocation): the owner vault follows, when the personal sync is open. */
async function saveVault(local: LedgerArchive) {
  const connection = await readConnection().catch(() => null);
  if (connection) await ensureOwnerAccess(local, connection).catch(() => undefined);
}

/** The owner invites someone: returns the code to hand over, with the server address. */
export function inviteToSharedSpace(spaceId: string, label: string, role: 'editor' | 'viewer') {
  return runSyncOperation(async () => {
    const local = await archive();
    const link = await linkOf(local, spaceId);
    const { channel, transport: remote } = transport(link);
    await syncSpace(local, remote, spaceId, syncRandomness);
    const invitation = await prepareSpaceInvitation(remote, link, syncRandomness);
    // The member key is stored before the server knows the invitation: a lost response cannot lose it.
    const current = await linkOf(local, spaceId);
    await local.saveSpaceLink({ ...current, state: { ...current.state, ownerKeys: { ...current.state.ownerKeys, [invitation.memberId]: invitation.memberKey } } });
    const { expiresAt } = await channel.inviteToSpace({ ...invitation.request, role });
    await local.saveSpaceMember({ spaceId, memberId: invitation.memberId, label, role, status: 'invited' });
    await syncSpace(local, remote, spaceId, syncRandomness);
    await saveVault(local);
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

/** Hands the space over to another active member, with the member keys it needs to manage it. */
export function transferSpaceOwnership(spaceId: string, memberId: string) {
  return runSyncOperation(async () => {
    const local = await archive();
    const link = await linkOf(local, spaceId);
    const { channel, transport: remote } = transport(link);
    await syncSpace(local, remote, spaceId, syncRandomness);
    await channel.transferSpace(prepareOwnershipTransfer(link, memberId, syncRandomness));
    // This device is an editor now: it no longer keeps the other members' keys.
    const current = await linkOf(local, spaceId);
    const { ownerKeys: _handedOver, ...state } = current.state;
    await local.saveSpaceLink({ ...current, state });
    await syncSpace(local, remote, spaceId, syncRandomness);
  });
}

/** Revokes a member and rotates the space key in the same server transaction. */
export function revokeSpaceMember(spaceId: string, memberId: string) {
  return runSyncOperation(async () => {
    const local = await archive();
    const { channel, transport: remote } = transport(await linkOf(local, spaceId));
    await syncSpace(local, remote, spaceId, syncRandomness);
    const { local: expected, request, next } = await prepareSpaceRevocation(local, remote, spaceId, memberId, syncRandomness);
    const { revision } = await channel.revokeFromSpace(request);
    if (!await local.applySpaceSync(expected, revokedState(expected.link.state, memberId, revision, next),
      applySharedSpaceBackup(expected.backup, next, spaceId))) {
      // Something changed locally meanwhile: the next sync reads the rotated copy from the server.
      await syncSpace(local, remote, spaceId, syncRandomness);
    }
    await saveVault(local);
  });
}

/** Unsent credentials of a claim, kept for a retry with the same code after a lost response. */
const pendingClaims = new Map<string, string>();

/**
 * Accepts an invitation: registers this device's credential, opens the one-time envelope with the member key, stores
 * the link, tells the server to delete the envelope, then receives the shared copy.
 */
export function joinSharedSpace(origin: string, code: string) {
  return runSyncOperation(async () => {
    const endpoint = endpointOrigin(origin);
    const invite = code.trim();
    const { claim, inviteKey } = deriveSpaceInvitation(invite);
    inviteKey.fill(0);
    const local = await archive();
    const token = pendingClaims.get(invite) ?? encodeDeviceToken(syncRandomness.random(32));
    pendingClaims.set(invite, token);
    const joined = await syncChannel(endpoint, token).claimSpace({ claim, token });
    const memberKey = openSpaceInvitation(invite, joined.spaceId, joined.invite);
    try {
      const existing = (await local.spaceLinks()).find(item => item.spaceId === joined.spaceId);
      if (!existing || existing.token !== token) {
        await local.saveSpaceLink({ spaceId: joined.spaceId, memberId: joined.memberId, origin: endpoint, token,
          memberKey: bytesToHex(memberKey), state: { revision: 0, base: null, attempt: null, problem: null } });
      }
    } finally { memberKey.fill(0); }
    const { channel, transport: remote } = transport({ origin: endpoint, token });
    await channel.ackSpace({ invite: true });
    pendingClaims.delete(invite);
    await syncSpace(local, remote, joined.spaceId, syncRandomness);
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

import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

import { parseBackup } from '../local-ledger/backup.ts';
import { decodeRecoveryKey, encodeRecoveryKey, openSyncBytes, recoverSyncKey, sealSyncBytes } from '../local-ledger/sync-encryption.ts';
import type { SealedSnapshot, SealedWrite } from '../local-ledger/sync-encryption.ts';
import type { LedgerArchive } from '../local-ledger/archive.ts';
import { SyncHttpError } from './channel.ts';
import type { SealedRotation } from './channel.ts';
import type { SyncCheckpoint, SyncLocalSnapshot } from './checkpoint.ts';
import { encodeDeviceToken } from './device-token.ts';
import { ArchiveMergeConflict, backupsEqual, isEmptyArchive, mergeArchives } from './merge.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });
type LocalArchive = Pick<LedgerArchive, 'syncSnapshot' | 'applySyncCheckpoint'>;
type Transport = { pull: () => Promise<SealedSnapshot>; push: (write: SealedWrite) => Promise<{ revision: number }> };
type Randomness = { id: () => string; random: (size: number) => Uint8Array };

function sealBackup(backup: string, key: Uint8Array, nonce: Uint8Array, id: string, revision: number) {
  const bytes = encoder.encode(backup);
  try { return sealSyncBytes(bytes, key, nonce, id, { revision }); }
  finally { bytes.fill(0); }
}

function provisionBackup(backup: string, archiveId: string, revision: number, random: Randomness['random'], recoveryKey = random(32)) {
  const archiveKey = random(32);
  try {
    const envelope = sealBackup(backup, archiveKey, random(12), archiveId, revision);
    const recovery = sealSyncBytes(archiveKey, recoveryKey, random(12), archiveId, 'recovery');
    return { provisioning: { id: archiveId, envelope, recovery }, recoveryCode: encodeRecoveryKey(recoveryKey) };
  } finally {
    archiveKey.fill(0);
    recoveryKey.fill(0);
  }
}

export function prepareArchiveProvisioning(backup: string, { id, random }: Randomness) {
  parseBackup(backup);
  return provisionBackup(backup, id(), 0, random);
}

export function prepareFamilyProvisioning(backup: string, origin: string, invitation: string, recoveryCode: string, random: Randomness['random']) {
  if (!/^[\w-]{43}$/.test(invitation)) throw new Error('Invalid family invitation');
  parseBackup(backup);
  const key = decodeRecoveryKey(recoveryCode);
  try {
    // The invitee can retry after losing the response with the same invitation and recovery code.
    const token = encodeDeviceToken(hmac(sha256, key, encoder.encode(`quadra-family-token:${origin}:${invitation}`)));
    const uuid = hmac(sha256, key, encoder.encode(`quadra-family-archive:${origin}:${invitation}`)).slice(0, 16);
    uuid[6] = (uuid[6]! & 0x0f) | 0x40;
    uuid[8] = (uuid[8]! & 0x3f) | 0x80;
    const hex = bytesToHex(uuid);
    const id = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
    return { token, ...provisionBackup(backup, id, 0, random, key) };
  } finally { key.fill(0); }
}

function openBackup(snapshot: SealedSnapshot, key: Uint8Array) {
  const bytes = openSyncBytes(snapshot.envelope, key, snapshot.id, { revision: snapshot.revision });
  try {
    const backup = decoder.decode(bytes);
    parseBackup(backup);
    return backup;
  } finally { bytes.fill(0); }
}

export async function connectArchive(archive: LocalArchive, remote: Transport, recoveryCode: string,
  { archiveId, claimedBackup }: { archiveId?: string; claimedBackup?: string } = {}) {
  const server = await remote.pull();
  if (archiveId && server.id !== archiveId) throw new Error('Unexpected archive');
  const key = recoverSyncKey(server.recovery, recoveryCode, server.id);
  try {
    const backup = openBackup(server, key);
    // The first family claim can use its own authenticated upload as the base, even after local edits.
    const ownUpload = claimedBackup !== undefined && server.revision === 0 && backupsEqual(claimedBackup, backup);
    for (let retry = 0; retry < (ownUpload ? 12 : 1); retry++) {
      const local = await archive.syncSnapshot();
      if (local.checkpoint) {
        if (local.checkpoint.archiveId !== server.id) throw new Error('Disconnect the previous archive before connecting');
        ensureServerRevision(server, local.checkpoint, backup);
        return { archiveId: server.id, key };
      }
      if (!ownUpload && !isEmptyArchive(local.backup) && !backupsEqual(local.backup, backup)) throw new ArchiveMergeConflict([]);
      const checkpoint: SyncCheckpoint = { archiveId: server.id, revision: server.revision, base: backup, attempt: null };
      if (await archive.applySyncCheckpoint(local, checkpoint, ownUpload ? local.backup : backup)) {
        return { archiveId: server.id, key };
      }
    }
    throw new Error('The local archive changed. Retry the connection.');
  } catch (error) {
    key.fill(0);
    throw error;
  }
}

function ensureServerRevision(server: SealedSnapshot, checkpoint: SyncCheckpoint, backup: string) {
  if (server.id !== checkpoint.archiveId || server.revision < checkpoint.revision) throw new Error('Unexpected archive revision');
  if (server.revision === checkpoint.revision && !backupsEqual(checkpoint.base, backup)) throw new Error('Different copies at the same revision');
}

export async function syncArchive(archive: LocalArchive, remote: Transport, key: Uint8Array, archiveId: string,
  { id, random }: Randomness): Promise<number> {
  for (let retry = 0; retry < 12; retry++) {
    const local: SyncLocalSnapshot = await archive.syncSnapshot();
    const checkpoint = local.checkpoint;
    if (!checkpoint || checkpoint.archiveId !== archiveId) throw new Error('Archive is disconnected');
    if (checkpoint.rotation) throw new Error('Finish key rotation first');
    if (checkpoint.attempt) {
      const { write, local: before, merged } = checkpoint.attempt;
      let receipt: { revision: number };
      try {
        receipt = await remote.push(write);
      } catch (error) {
        if (!(error instanceof SyncHttpError && error.status === 409 && error.code === 'archive_changed')) throw error;
        await archive.applySyncCheckpoint(local, { ...checkpoint, attempt: null });
        continue;
      }
      if (receipt.revision !== write.expected + 1) throw new Error('Invalid sync receipt');
      const current = mergeArchives(before, local.backup, merged);
      await archive.applySyncCheckpoint(local, { ...checkpoint, revision: receipt.revision, base: merged, attempt: null }, current);
      continue;
    }

    const server = await remote.pull();
    const received = openBackup(server, key);
    ensureServerRevision(server, checkpoint, received);
    const merged = mergeArchives(checkpoint.base, local.backup, received);
    if (backupsEqual(merged, received)) {
      if (await archive.applySyncCheckpoint(local, { ...checkpoint, revision: server.revision, base: received }, merged)) {
        return server.revision;
      }
    } else {
      const write = {
        id: id(), expected: server.revision,
        envelope: sealBackup(merged, key, random(12), server.id, server.revision + 1),
      };
      await archive.applySyncCheckpoint(local, { ...checkpoint, attempt: { local: local.backup, merged, write } });
    }
  }
  throw new Error('The archive kept changing. Retry sync.');
}

export async function reviewRemoteCopy(archive: LocalArchive, remote: Transport, key: Uint8Array, archiveId: string) {
  const expected = await archive.syncSnapshot();
  const checkpoint = expected.checkpoint;
  if (!checkpoint || checkpoint.archiveId !== archiveId || checkpoint.rotation) throw new Error('Archive is busy or disconnected');
  const server = await remote.pull();
  const backup = openBackup(server, key);
  ensureServerRevision(server, checkpoint, backup);
  return { expected, archiveId, revision: server.revision, backup };
}

export async function adoptRemoteCopy(archive: LocalArchive, remote: Transport, key: Uint8Array,
  review: Awaited<ReturnType<typeof reviewRemoteCopy>>) {
  const latest = await remote.pull();
  if (latest.id !== review.archiveId || latest.revision !== review.revision ||
      !backupsEqual(openBackup(latest, key), review.backup)) throw new Error('The remote copy changed. Review it again.');
  const { expected, archiveId, revision, backup } = review;
  if (!await archive.applySyncCheckpoint(expected, { archiveId, revision, base: backup, attempt: null }, backup, true)) {
    throw new Error('The local copy changed. Review it again.');
  }
  return revision;
}

export async function prepareKeyRotation(archive: LocalArchive, remote: Transport, key: Uint8Array, archiveId: string,
  { id, random }: Randomness) {
  const local = await archive.syncSnapshot();
  const checkpoint = local.checkpoint;
  if (!checkpoint || checkpoint.archiveId !== archiveId || checkpoint.attempt || checkpoint.rotation) {
    throw new Error('Archive is busy or disconnected');
  }
  const server = await remote.pull();
  const backup = openBackup(server, key);
  ensureServerRevision(server, checkpoint, backup);
  if (!backupsEqual(local.backup, backup)) throw new Error('Sync local changes before rotating keys');
  const next = provisionBackup(backup, archiveId, server.revision + 1, random);
  const { envelope, recovery } = next.provisioning;
  const rotation = { write: { id: id(), expected: server.revision, envelope, recovery }, started: false };
  if (!await archive.applySyncCheckpoint(local, { ...checkpoint, base: backup, revision: server.revision, rotation })) {
    throw new Error('The archive changed before key rotation');
  }
  return { recoveryCode: next.recoveryCode, rotation };
}

export async function cancelUnsentKeyRotation(archive: LocalArchive, archiveId: string) {
  const local = await archive.syncSnapshot();
  const checkpoint = local.checkpoint;
  if (!checkpoint || checkpoint.archiveId !== archiveId || !checkpoint.rotation || checkpoint.rotation.started) {
    throw new Error('The rotation already started');
  }
  const { rotation: _rotation, ...cleared } = checkpoint;
  if (!await archive.applySyncCheckpoint(local, cleared)) throw new Error('The archive changed before cancellation');
}

export async function finishKeyRotation(archive: LocalArchive, rotate: (write: SealedRotation) => Promise<{ revision: number }>,
  archiveId: string, recoveryCode: string, keepKey: (key: Uint8Array) => Promise<void>) {
  const local = await archive.syncSnapshot();
  const checkpoint = local.checkpoint;
  const rotation = checkpoint?.rotation;
  if (!checkpoint || checkpoint.archiveId !== archiveId || !rotation) throw new Error('No key rotation in progress');
  const write = rotation.write;
  const key = recoverSyncKey(write.recovery, recoveryCode, archiveId);
  try {
    const backup = openBackup({ id: archiveId, revision: write.expected + 1, envelope: write.envelope, recovery: write.recovery }, key);
    if (!backupsEqual(checkpoint.base, backup)) throw new Error('The archive changed before key rotation');
    if (!rotation.started && !await archive.applySyncCheckpoint(local, { ...checkpoint, rotation: { write, started: true } })) {
      throw new Error('The archive changed before key rotation');
    }
    let revision: number;
    try {
      ({ revision } = await rotate(write));
    } catch (error) {
      if (error instanceof SyncHttpError && error.status === 409 && error.code === 'archive_changed') {
        await settleRotation(archive, archiveId, write.id);
      }
      throw error;
    }
    if (revision !== write.expected + 1) throw new Error('Invalid rotation receipt');
    await keepKey(key);
    await settleRotation(archive, archiveId, write.id, revision);
    return revision;
  } finally { key.fill(0); }
}

async function settleRotation(archive: LocalArchive, archiveId: string, id: string, revision?: number) {
  for (let retry = 0; retry < 12; retry++) {
    const local = await archive.syncSnapshot();
    const checkpoint = local.checkpoint;
    if (!checkpoint || checkpoint.archiveId !== archiveId) throw new Error('Archive is disconnected');
    if (checkpoint.rotation?.write.id !== id) return;
    const { rotation: _rotation, ...cleared } = checkpoint;
    if (await archive.applySyncCheckpoint(local, { ...cleared, revision: revision ?? checkpoint.revision })) return;
  }
  throw new Error('The archive kept changing. Retry key rotation.');
}

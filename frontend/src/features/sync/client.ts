import { parseBackup } from '../local-ledger/backup.ts';
import { encodeRecoveryKey, openSyncBytes, recoverSyncKey, sealSyncBytes } from '../local-ledger/sync-encryption.ts';
import type { SealedSnapshot, SealedWrite } from '../local-ledger/sync-encryption.ts';
import type { LedgerArchive } from '../local-ledger/archive.ts';
import { SyncHttpError } from './channel.ts';
import type { SyncCheckpoint, SyncLocalSnapshot } from './checkpoint.ts';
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

export function prepareArchiveProvisioning(backup: string, { id, random }: Randomness) {
  parseBackup(backup);
  const archiveId = id();
  const archiveKey = random(32);
  const recoveryKey = random(32);
  try {
    const envelope = sealBackup(backup, archiveKey, random(12), archiveId, 0);
    const recovery = sealSyncBytes(archiveKey, recoveryKey, random(12), archiveId, 'recovery');
    return { provisioning: { id: archiveId, envelope, recovery }, recoveryCode: encodeRecoveryKey(recoveryKey) };
  } finally {
    archiveKey.fill(0);
    recoveryKey.fill(0);
  }
}

function openBackup(snapshot: SealedSnapshot, key: Uint8Array) {
  const bytes = openSyncBytes(snapshot.envelope, key, snapshot.id, { revision: snapshot.revision });
  try {
    const backup = decoder.decode(bytes);
    parseBackup(backup);
    return backup;
  } finally { bytes.fill(0); }
}

export async function connectArchive(archive: LocalArchive, remote: Transport, recoveryCode: string) {
  const server = await remote.pull();
  const key = recoverSyncKey(server.recovery, recoveryCode, server.id);
  try {
    const backup = openBackup(server, key);
    const local = await archive.syncSnapshot();
    if (local.checkpoint && local.checkpoint.archiveId !== server.id) {
      throw new Error('Disconnect the previous archive before connecting');
    }
    if (!local.checkpoint) {
      if (!isEmptyArchive(local.backup) && !backupsEqual(local.backup, backup)) throw new ArchiveMergeConflict([]);
      const checkpoint: SyncCheckpoint = { archiveId: server.id, revision: server.revision, base: backup, attempt: null };
      if (!await archive.applySyncCheckpoint(local, checkpoint, backup)) throw new Error('The local archive changed. Retry the connection.');
    } else {
      ensureServerRevision(server, local.checkpoint, backup);
    }
    return { archiveId: server.id, key };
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
      if (backupsEqual(local.backup, received) && checkpoint.revision === server.revision) return server.revision;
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

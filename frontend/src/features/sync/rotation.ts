import { parseBackup } from '../local-ledger/backup.ts';
import { openSyncBytes, recoverSyncKey } from '../local-ledger/sync-encryption.ts';
import type { SealedSnapshot } from '../local-ledger/sync-encryption.ts';
import type { LedgerArchive } from '../local-ledger/archive.ts';
import type { DeviceInfo } from './channel.ts';
import { backupsEqual } from './merge.ts';

const decoder = new TextDecoder('utf-8', { fatal: true });

type LocalArchive = Pick<LedgerArchive, 'syncSnapshot'>;
type RotationChannel = {
  pull: () => Promise<SealedSnapshot>;
  devices: () => Promise<{ currentDeviceId: string; devices: DeviceInfo[] }>;
};

export type PreRotationCheck = {
  revision: number;
  localRevision: number | null;
  currentDeviceId: string;
  isManager: boolean;
  otherActiveDevices: number;
  revokedDevices: number;
  hasPendingLocalChanges: boolean;
  serverAhead: boolean;
  hasPendingRotation: boolean;
  ready: boolean;
};

export type PostRotationCheck = {
  revision: number;
  expectedRevision: number;
  keyVerified: boolean;
  otherActiveDevices: number;
  revokedDevices: number;
  ok: boolean;
};

function openVerifiedBackup(snapshot: SealedSnapshot, key: Uint8Array) {
  const bytes = openSyncBytes(snapshot.envelope, key, snapshot.id, { revision: snapshot.revision });
  try {
    const backup = decoder.decode(bytes);
    parseBackup(backup);
    return backup;
  } finally {
    bytes.fill(0);
  }
}

/**
 * Checks whether this device can start a guided key rotation right now:
 * admin role, no pending local edits, server aligned with the verified revision,
 * and no rotation already in progress.
 */
export async function checkBeforeKeyRotation(
  archive: LocalArchive,
  channel: RotationChannel,
  key: Uint8Array,
  archiveId: string,
): Promise<PreRotationCheck> {
  const [local, deviceList] = await Promise.all([archive.syncSnapshot(), channel.devices()]);
  const checkpoint = local.checkpoint;
  if (!checkpoint || checkpoint.archiveId !== archiveId) throw new Error('Archive is disconnected');

  const current = deviceList.devices.find(device => device.id === deviceList.currentDeviceId);
  const isManager = !!current && !current.revoked && current.canManage;
  const otherActiveDevices = deviceList.devices.filter(device => !device.revoked && device.id !== deviceList.currentDeviceId).length;
  const revokedDevices = deviceList.devices.filter(device => device.revoked).length;

  if (checkpoint.rotation) {
    return {
      revision: checkpoint.revision,
      localRevision: checkpoint.revision,
      currentDeviceId: deviceList.currentDeviceId,
      isManager,
      otherActiveDevices,
      revokedDevices,
      hasPendingLocalChanges: false,
      serverAhead: false,
      hasPendingRotation: true,
      ready: false,
    };
  }

  const server = await channel.pull();
  if (server.id !== archiveId || server.revision < checkpoint.revision) throw new Error('Unexpected archive revision');
  const remoteBackup = openVerifiedBackup(server, key);
  const hasPendingLocalChanges = !!checkpoint.attempt || !backupsEqual(local.backup, remoteBackup);
  const serverAhead = server.revision > checkpoint.revision;
  const ready = isManager && !hasPendingLocalChanges && !serverAhead;

  return {
    revision: server.revision,
    localRevision: checkpoint.revision,
    currentDeviceId: deviceList.currentDeviceId,
    isManager,
    otherActiveDevices,
    revokedDevices,
    hasPendingLocalChanges,
    serverAhead,
    hasPendingRotation: false,
    ready,
  };
}

/**
 * Verifies the server state right after a key rotation: the new recovery code
 * opens the server envelope, the decrypted backup matches the local copy, and
 * no other device remains active.
 */
export async function verifyAfterKeyRotation(
  archive: LocalArchive,
  channel: RotationChannel,
  recoveryCode: string,
  archiveId: string,
  expectedRevision: number,
): Promise<PostRotationCheck> {
  const [local, deviceList, server] = await Promise.all([
    archive.syncSnapshot(),
    channel.devices(),
    channel.pull(),
  ]);
  const otherActiveDevices = deviceList.devices.filter(device => !device.revoked && device.id !== deviceList.currentDeviceId).length;
  const revokedDevices = deviceList.devices.filter(device => device.revoked).length;
  let keyVerified = false;
  if (server.id === archiveId && server.revision >= expectedRevision) {
    let recovered: Uint8Array | undefined;
    try {
      recovered = recoverSyncKey(server.recovery, recoveryCode, archiveId);
      const remoteBackup = openVerifiedBackup(server, recovered);
      keyVerified = backupsEqual(local.backup, remoteBackup);
    } catch {
      keyVerified = false;
    } finally {
      recovered?.fill(0);
    }
  }
  return {
    revision: server.revision,
    expectedRevision,
    keyVerified,
    otherActiveDevices,
    revokedDevices,
    ok: keyVerified && otherActiveDevices === 0 && server.revision >= expectedRevision,
  };
}

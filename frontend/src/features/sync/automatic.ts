import { hexToBytes } from '@noble/hashes/utils.js';
import { getRandomValues, randomUUID } from 'expo-crypto';

import { refreshReminders } from '../local-ledger/calendar-reminders';
import { getProfile } from '../demo/profile';
import { getArchiveForProfile } from '../local-ledger/database';
import { SyncHttpError, syncChannel } from './channel';
import { syncArchive } from './client';
import { ArchiveMergeConflict, backupsEqual } from './merge';
import { readConnection } from './session';

export const syncRandomness = { id: randomUUID, random: (size: number) => getRandomValues(new Uint8Array(size)) };

type SyncResult =
  | { archiveId: string; status: 'done'; revision: number; pending: boolean }
  | { archiveId: string; status: 'conflict' | 'revoked' };

const listeners = new Set<(result: SyncResult) => void>();
let paused: SyncResult | undefined;
let tail: Promise<unknown> = Promise.resolve();
let scheduled = 0;

export function onAutomaticSync(listener: (result: SyncResult) => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function automaticSyncProblem(archiveId: string) {
  return paused?.archiveId === archiveId ? paused.status : undefined;
}

export function clearAutomaticSyncProblem() {
  paused = undefined;
}

export function runSyncOperation<T>(work: () => Promise<T>): Promise<T> {
  scheduled += 1;
  const result = tail.then(work);
  tail = result.then(() => undefined, () => undefined);
  return result.finally(() => { scheduled -= 1; });
}

export async function syncAutomatically() {
  if (scheduled > 0 || getProfile() === 'demo') return;
  await runSyncOperation(async () => {
    if (getProfile() === 'demo') return;
    const connection = await readConnection();
    if (!connection?.automatic || automaticSyncProblem(connection.archiveId)) return;
    const archive = await getArchiveForProfile('personal');
    if (!archive) return;
    const { checkpoint } = await archive.syncSnapshot();
    if (!checkpoint || checkpoint.archiveId !== connection.archiveId || checkpoint.rotation) return;
    const key = hexToBytes(connection.keyHex);
    try {
      const revision = await syncArchive(archive, syncChannel(connection.origin, connection.token), key, connection.archiveId, syncRandomness);
      const local = await archive.syncSnapshot();
      const pending = Boolean(local.checkpoint && (local.checkpoint.attempt || !backupsEqual(local.checkpoint.base, local.backup)));
      for (const listener of listeners) listener({ status: 'done', archiveId: connection.archiveId, revision, pending });
      if (revision !== checkpoint.revision) void refreshReminders().catch(() => undefined);
    } catch (error) {
      if (error instanceof ArchiveMergeConflict || (error instanceof SyncHttpError && error.status === 401)) {
        paused = { status: error instanceof ArchiveMergeConflict ? 'conflict' : 'revoked', archiveId: connection.archiveId };
        for (const listener of listeners) listener(paused);
      }
    } finally {
      key.fill(0);
    }
  });
}

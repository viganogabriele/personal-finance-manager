import { hexToBytes } from '@noble/hashes/utils.js';
import { getRandomValues, randomUUID } from 'expo-crypto';
import { refreshReminders } from '../local-ledger/calendar-reminders';
import { getProfile } from '../demo/profile';
import { getArchiveForProfile } from '../local-ledger/database';
import { syncChannel } from './channel';
import { syncArchive } from './client';
import { backupsEqual } from './merge';
import { readConnection } from './session';
import { createAutomaticSync } from './automatic-core';

export const syncRandomness = { id: randomUUID, random: (size: number) => getRandomValues(new Uint8Array(size)) };
const automatic = createAutomaticSync({
  isDemo: () => getProfile() === 'demo',
  readConnection,
  async sync(connection) {
    const archive = await getArchiveForProfile('personal');
    if (!archive) throw new Error('Archive unavailable');
    const { checkpoint } = await archive.syncSnapshot();
    if (!checkpoint || checkpoint.archiveId !== connection.archiveId || checkpoint.rotation) throw new Error('Archive unavailable');
    const key = hexToBytes(connection.keyHex);
    try {
      const revision = await syncArchive(archive, syncChannel(connection.origin, connection.token), key, connection.archiveId, syncRandomness);
      const local = await archive.syncSnapshot();
      const pending = Boolean(local.checkpoint && (local.checkpoint.attempt || !backupsEqual(local.checkpoint.base, local.backup)));
      if (revision !== checkpoint.revision) void refreshReminders().catch(() => undefined);
      return { revision, pending };
    } finally { key.fill(0); }
  },
});
export const onAutomaticSync = automatic.subscribe;
export const automaticSyncProblem = automatic.problem;
export const clearAutomaticSyncProblem = automatic.clear;
export const runSyncOperation = automatic.runOperation;
export const syncAutomatically = automatic.run;

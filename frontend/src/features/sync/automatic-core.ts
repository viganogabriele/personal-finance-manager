import { ArchiveMergeConflict } from './merge.ts';
import { SyncHttpError } from './channel.ts';
import { publishAutomaticSyncStatus } from './status.ts';

export type SyncResult = { archiveId: string; status: 'done'; revision: number; pending: boolean } | { archiveId: string; status: 'conflict' | 'revoked' };
export function createAutomaticSync<C extends { archiveId: string; automatic?: boolean }>(deps: {
  isDemo(): boolean;
  readConnection(): Promise<C | null | undefined>;
  sync(connection: C): Promise<{ revision: number; pending: boolean }>;
}) {
  const listeners = new Set<(result: SyncResult) => void>();
  let paused: SyncResult | undefined;
  let tail: Promise<unknown> = Promise.resolve();
  let scheduled = 0;
  const notify = (result: SyncResult) => {
    for (const listener of listeners) { try { listener(result); } catch { /* Observers cannot interrupt sync. */ } }
  };
  function runOperation<T>(work: () => Promise<T>): Promise<T> {
    scheduled += 1;
    const result = tail.then(work);
    tail = result.then(() => undefined, () => undefined);
    return result.finally(() => { scheduled -= 1; });
  }
  return {
    subscribe(listener: (result: SyncResult) => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    problem(archiveId: string) { return paused?.archiveId === archiveId ? paused.status : undefined; },
    clear() { paused = undefined; publishAutomaticSyncStatus({ phase: 'idle' }); },
    runOperation,
    async run() {
      if (scheduled > 0 || deps.isDemo()) return;
      await runOperation(async () => {
        if (deps.isDemo()) return;
        let archiveId: string | undefined;
        try {
          const connection = await deps.readConnection();
          if (!connection?.automatic) { publishAutomaticSyncStatus({ phase: 'idle' }); return; }
          archiveId = connection.archiveId;
          if (paused?.archiveId === archiveId) return;
          publishAutomaticSyncStatus({ phase: 'syncing', archiveId });
          const { revision, pending } = await deps.sync(connection);
          publishAutomaticSyncStatus({ phase: 'synced', archiveId, revision, pending });
          notify({ status: 'done', archiveId, revision, pending });
        } catch (error) {
          const reason = error instanceof ArchiveMergeConflict ? 'conflict' : error instanceof SyncHttpError && error.status === 401 ? 'revoked' : 'unavailable';
          publishAutomaticSyncStatus({ phase: 'error', archiveId, reason });
          if (archiveId && reason !== 'unavailable') { paused = { status: reason, archiveId }; notify(paused); }
        }
      });
    },
  };
}

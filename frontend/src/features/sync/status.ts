/** In-memory automatic sync status; contains no archive data or credentials. */
export type AutomaticSyncStatus =
  | { phase: 'idle' }
  | { phase: 'syncing'; archiveId: string }
  | { phase: 'synced'; archiveId: string; revision: number; pending: boolean }
  | { phase: 'error'; archiveId?: string; reason: 'conflict' | 'revoked' | 'unavailable' };
let current: AutomaticSyncStatus = { phase: 'idle' };
const listeners = new Set<() => void>();
export function getAutomaticSyncStatus(): AutomaticSyncStatus { return current; }
export function subscribeAutomaticSyncStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function publishAutomaticSyncStatus(status: AutomaticSyncStatus): void {
  current = Object.freeze(status);
  for (const listener of listeners) {
    try { listener(); } catch { /* Consumers must not interrupt synchronization. */ }
  }
}

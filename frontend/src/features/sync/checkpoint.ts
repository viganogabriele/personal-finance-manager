import type { SealedWrite } from '../local-ledger/sync-encryption.ts';

export type SyncCheckpoint = {
  archiveId: string;
  revision: number;
  base: string;
  attempt: null | { local: string; merged: string; write: SealedWrite };
};

export type SyncLocalSnapshot = { backup: string; checkpoint: SyncCheckpoint | null };

import type { SealedWrite } from '../local-ledger/sync-encryption.ts';
import type { SealedRotation } from './channel.ts';

export type SyncCheckpoint = {
  archiveId: string;
  revision: number;
  base: string;
  attempt: null | { local: string; merged: string; write: SealedWrite };
  rotation?: { write: SealedRotation; started: boolean };
};

export type SyncLocalSnapshot = { backup: string; checkpoint: SyncCheckpoint | null };

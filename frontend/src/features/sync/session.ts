export type SyncConnection = {
  origin: string;
  token: string;
  archiveId: string;
  keyHex: string;
};
export type PendingClaim = { origin: string; code: string; token: string };

// Web asks for the recovery key again after closing/reloading the tab. The
// non-secret checkpoint and pending encrypted write are in the local archive.
let connection: SyncConnection | null = null;
let pending: PendingClaim | null = null;
export async function readConnection() { return connection; }
export async function saveConnection(value: SyncConnection | null) { connection = value; }
export async function readPendingClaim() { return pending; }
export async function savePendingClaim(value: PendingClaim | null) { pending = value; }

export type SyncConnection = {
  origin: string;
  token: string;
  archiveId: string;
  keyHex: string;
  automatic?: boolean;
};
export type PendingClaim = { origin: string; code: string; token: string };

// Web asks for the recovery key again after closing/reloading the tab. The
// non-secret checkpoint and pending encrypted write are in the local archive.
let connection: SyncConnection | null = null;
let pending: PendingClaim | null = null;
export async function readConnection() { return connection; }
export async function saveConnection(value: SyncConnection | null, _recoveryCode?: string) { connection = value; }
export async function readPendingClaim() { return pending; }
export async function savePendingClaim(value: PendingClaim | null) { pending = value; }
export async function savedConnectionOrigin(): Promise<string | null> { return null; }
export async function unlockSavedToken(_origin: string, _recoveryCode: string): Promise<string | null> { return null; }
export async function stageRotationCredential(_value: SyncConnection, _recoveryCode: string) {}
export async function savedAutomaticSync(origin: string, archiveId: string) {
  return connection?.origin === origin && connection.archiveId === archiveId && connection.automatic === true;
}

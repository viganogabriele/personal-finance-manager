import { migrateAccountOrder } from './migrate-account-order';
import { randomUUID } from 'expo-crypto';
import { openDatabaseAsync } from 'expo-sqlite';
import { LedgerArchive } from './archive';

async function openArchive() {
  const db = await openDatabaseAsync('quadra.db', { useNewConnection: true });
  const archive = new LedgerArchive(db, randomUUID);
  try {
    await archive.initialize();
    await migrateAccountOrder(archive);
    return archive;
  } catch (error) {
    await db.closeAsync();
    throw error;
  }
}

let opening: Promise<LedgerArchive> | undefined;

export function getLocalArchive(): Promise<LedgerArchive | null> {
  opening ??= openArchive().catch(error => {
    opening = undefined;
    throw error;
  });
  return opening;
}

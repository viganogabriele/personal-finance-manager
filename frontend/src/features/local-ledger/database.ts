import { getProfile } from '../demo/profile';
import { migrateAccountOrder } from './migrate-account-order';
import { randomUUID } from 'expo-crypto';
import { openDatabaseAsync } from 'expo-sqlite';
import { LedgerArchive } from './archive';

async function openArchive(demo: boolean) {
  const db = await openDatabaseAsync(demo ? 'quadra-demo.db' : 'quadra.db', { useNewConnection: true });
  const archive = new LedgerArchive(db, randomUUID);
  try {
    await archive.initialize();
    if (!demo) await migrateAccountOrder(archive);
    return archive;
  } catch (error) {
    await db.closeAsync();
    throw error;
  }
}

const openings: Partial<Record<'personal' | 'demo', Promise<LedgerArchive>>> = {};

export function getArchiveForProfile(profile: 'personal' | 'demo'): Promise<LedgerArchive | null> {
  openings[profile] ??= openArchive(profile === 'demo').catch(error => {
    delete openings[profile];
    throw error;
  });
  return openings[profile]!;
}

export function getLocalArchive(): Promise<LedgerArchive | null> {
  return getArchiveForProfile(getProfile());
}

export async function withTemporaryArchive<T>(work: (archive: LedgerArchive) => Promise<T>) {
  const db = await openDatabaseAsync(':memory:', { useNewConnection: true });
  try {
    const archive = new LedgerArchive(db, randomUUID);
    await archive.initialize();
    return await work(archive);
  } finally {
    await db.closeAsync();
  }
}

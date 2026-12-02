import { getProfile } from '../demo/profile';
// Metro needs a static import to resolve the WASM asset URL in Web development.
import wasm from 'sql.js/dist/sql-wasm-browser.wasm';
import { LedgerArchive } from './archive';

async function openArchive(demo: boolean) {
  const [{ default: initSqlJs }, { IndexedArchiveDatabase, openIndexedArchive }] = await Promise.all([
    import('sql.js/dist/sql-wasm-browser.js'),
    import('./indexed-archive-db'),
  ]);
  const sqlite = await initSqlJs({ locateFile: () => wasm });
  const storage = await openIndexedArchive(demo ? 'quadra-demo' : 'quadra');
  try {
    const archive = new LedgerArchive(new IndexedArchiveDatabase(sqlite, storage), () => crypto.randomUUID());
    await archive.initialize();
    return archive;
  } catch (error) {
    storage.close();
    throw error;
  }
}

const openings: Partial<Record<'personal' | 'demo', Promise<LedgerArchive>>> = {};

export function getArchiveForProfile(profile: 'personal' | 'demo'): Promise<LedgerArchive | null> {
  if (typeof indexedDB === 'undefined' || typeof globalThis.crypto?.randomUUID !== 'function') return Promise.resolve(null);
  openings[profile] ??= openArchive(profile === 'demo').catch(error => {
    delete openings[profile];
    throw error;
  });
  return openings[profile]!;
}

export function getLocalArchive(): Promise<LedgerArchive | null> {
  return getArchiveForProfile(getProfile());
}

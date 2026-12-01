import { LedgerArchive } from './archive';

async function openArchive() {
  const [{ default: initSqlJs }, { default: wasm }, { IndexedArchiveDatabase, openIndexedArchive }] = await Promise.all([
    import('sql.js/dist/sql-wasm-browser.js'),
    import('sql.js/dist/sql-wasm-browser.wasm'),
    import('./indexed-archive-db'),
  ]);
  const sqlite = await initSqlJs({ locateFile: () => wasm });
  const storage = await openIndexedArchive();
  try {
    const archive = new LedgerArchive(new IndexedArchiveDatabase(sqlite, storage), () => crypto.randomUUID());
    await archive.initialize();
    return archive;
  } catch (error) {
    storage.close();
    throw error;
  }
}

let opening: Promise<LedgerArchive> | undefined;

export function getLocalArchive(): Promise<LedgerArchive | null> {
  if (typeof indexedDB === 'undefined' || typeof globalThis.crypto?.randomUUID !== 'function') return Promise.resolve(null);
  opening ??= openArchive().catch(error => {
    opening = undefined;
    throw error;
  });
  return opening;
}

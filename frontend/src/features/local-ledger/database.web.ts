import { getProfile } from '../demo/profile';
import { migrateAccountOrder } from './migrate-account-order';
// Metro needs a static import to resolve the WASM asset URL in Web development.
import wasm from 'sql.js/dist/sql-wasm-browser.wasm';
import { LedgerArchive } from './archive';
import type { LedgerDatabase } from './archive';

async function loadSqlite() {
  const { default: initSqlJs } = await import('sql.js/dist/sql-wasm-browser.js');
  return initSqlJs({ locateFile: () => wasm });
}

async function openArchive(demo: boolean) {
  const [sqlite, { IndexedArchiveDatabase, openIndexedArchive }] = await Promise.all([
    loadSqlite(),
    import('./indexed-archive-db'),
  ]);
  const storage = await openIndexedArchive(demo ? 'quadra-demo' : 'quadra');
  try {
    const archive = new LedgerArchive(new IndexedArchiveDatabase(sqlite, storage), () => crypto.randomUUID());
    await archive.initialize();
    if (!demo) await migrateAccountOrder(archive);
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

export async function withTemporaryArchive<T>(work: (archive: LedgerArchive) => Promise<T>) {
  const sqlite = await loadSqlite();
  const db = new sqlite.Database();
  const connection: LedgerDatabase = {
    async execAsync(sql) { db.run(sql); },
    async runAsync(sql, ...params) { db.run(sql, params); },
    async getAllAsync<Row>(sql: string, ...params: (string | number | null)[]) {
      const [result] = db.exec(sql, params);
      return result?.values.map(values => Object.fromEntries(result.columns.map((column, index) => [column, values[index]])) as Row) ?? [];
    },
  };
  try {
    const archive = new LedgerArchive(connection, () => crypto.randomUUID());
    await archive.initialize();
    return await work(archive);
  } finally {
    db.close();
  }
}

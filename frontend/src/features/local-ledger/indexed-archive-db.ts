import type { Database, SqlJsStatic } from 'sql.js';
import type { LedgerDatabase } from './archive';

type Snapshot = { revision: number; bytes: Uint8Array };
type SqlValue = string | number | null;
const storeName = 'archives';
const archiveKey = 'local';
export const archiveChannel = 'quadra-archive-changes';

export function openIndexedArchive(name = 'quadra'): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const storage = request.result;
      storage.onversionchange = () => storage.close();
      resolve(storage);
    };
  });
}

function readSnapshot(storage: IDBDatabase): Promise<Snapshot | undefined> {
  return new Promise((resolve, reject) => {
    const transaction = storage.transaction(storeName, 'readonly');
    const request = transaction.objectStore(storeName).get(archiveKey);
    transaction.onabort = () => reject(transaction.error);
    transaction.oncomplete = () => resolve(request.result);
  });
}

function writeSnapshot(storage: IDBDatabase, revision: number, bytes: Uint8Array): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = storage.transaction(storeName, 'readwrite');
    const store = transaction.objectStore(storeName);
    const previous = store.get(archiveKey);
    let stale = false;
    previous.onsuccess = () => {
      const current = previous.result as Snapshot | undefined;
      if ((current?.revision ?? 0) !== revision) {
        stale = true;
        transaction.abort();
      } else {
        store.put({ revision: revision + 1, bytes }, archiveKey);
      }
    };
    transaction.onabort = () => reject(stale ? new Error('Archive changed in another tab. Retry the operation.') : transaction.error);
    transaction.oncomplete = () => resolve();
  });
}

export class IndexedArchiveDatabase implements LedgerDatabase {
  private database?: Database;
  private revision = 0;
  private inTransaction = false;
  private changed = false;
  private readonly sqlite: SqlJsStatic;
  private readonly storage: IDBDatabase;
  private readonly channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(archiveChannel);

  get archiveRevision() {
    return this.revision;
  }

  constructor(sqlite: SqlJsStatic, storage: IDBDatabase) {
    this.sqlite = sqlite;
    this.storage = storage;
  }

  private connection() {
    if (!this.database) throw new Error('No open archive operation');
    return this.database;
  }

  runConsistently<T>(work: () => Promise<T>): Promise<T> {
    const run = async () => {
      const snapshot = await readSnapshot(this.storage);
      const revision = snapshot?.revision ?? 0;
      if (!this.database || revision !== this.revision) {
        this.database?.close();
        this.database = new this.sqlite.Database(snapshot?.bytes);
        this.revision = revision;
      }
      this.database.run('PRAGMA foreign_keys = ON');
      this.inTransaction = false;
      this.changed = false;
      try {
        return await work();
      } catch (error) {
        // A failed IndexedDB compare-and-swap can follow an in-memory SQLite commit.
        this.database.close();
        this.database = undefined;
        throw error;
      }
    };
    // Web Locks avoid routine conflicts. The IndexedDB revision check also covers
    // browsers without Web Locks and contexts with an interrupted lock lifecycle.
    return navigator.locks ? navigator.locks.request('quadra-local-archive', run) : run();
  }

  async execAsync(sql: string) {
    const db = this.connection();
    if (sql === 'ROLLBACK' && !this.inTransaction) return;
    db.run(sql);
    if (sql === 'BEGIN IMMEDIATE') {
      this.inTransaction = true;
      this.changed = false;
    } else if (sql === 'COMMIT' || sql === 'ROLLBACK') {
      this.inTransaction = false;
      if (sql === 'COMMIT' && this.changed) {
        await writeSnapshot(this.storage, this.revision, db.export());
        this.revision++;
        this.channel?.postMessage(this.revision);
      }
    } else if (this.inTransaction) {
      this.changed = true;
    }
  }

  async getAllAsync<T>(sql: string, ...params: SqlValue[]): Promise<T[]> {
    const statement = this.connection().prepare(sql, params);
    try {
      const rows: T[] = [];
      while (statement.step()) rows.push(statement.getAsObject() as T);
      return rows;
    } finally {
      statement.free();
    }
  }

  async runAsync(sql: string, ...params: SqlValue[]) {
    const db = this.connection();
    db.run(sql, params);
    if (db.getRowsModified() > 0) this.changed = true;
  }
}

import { DatabaseSync } from 'node:sqlite';

import type { Command } from '../../frontend/src/domain/ledger/sync-contract.ts';
import type { SealedWrite } from '../../frontend/src/features/local-ledger/sync-encryption.ts';

type Operation = { id: string; command: Command };

export class PrototypeOutbox {
  private readonly db: DatabaseSync;

  constructor(filename: string) {
    this.db = new DatabaseSync(filename, { enableForeignKeyConstraints: true });
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS operations (id TEXT PRIMARY KEY NOT NULL, command TEXT NOT NULL, conflict TEXT);
      CREATE TABLE IF NOT EXISTS sealed_attempts (
        operation_id TEXT PRIMARY KEY NOT NULL REFERENCES operations(id) ON DELETE CASCADE,
        payload TEXT NOT NULL
      );
    `);
  }

  enqueue(operation: Operation) {
    this.db.prepare('INSERT INTO operations (id, command) VALUES (?, ?)').run(operation.id, JSON.stringify(operation.command));
  }

  pending() {
    return this.db.prepare('SELECT id, command, conflict FROM operations ORDER BY rowid').all().map(row => ({
      id: row.id as string, command: JSON.parse(row.command as string) as Command, conflict: row.conflict as string | null,
    }));
  }

  saveSealedAttempt(operationId: string, write: SealedWrite) {
    const saved = this.sealedAttempt(operationId);
    if (saved && JSON.stringify(saved) !== JSON.stringify(write)) throw new Error('Retry with the saved envelope');
    this.db.prepare('INSERT OR IGNORE INTO sealed_attempts VALUES (?, ?)').run(operationId, JSON.stringify(write));
  }

  sealedAttempt(operationId: string): SealedWrite | null {
    const row = this.db.prepare('SELECT payload FROM sealed_attempts WHERE operation_id = ?').get(operationId);
    return row ? JSON.parse(row.payload as string) as SealedWrite : null;
  }

  clearSealedAttempt(operationId: string) {
    this.db.prepare('DELETE FROM sealed_attempts WHERE operation_id = ?').run(operationId);
  }

  acknowledge(operationId: string) {
    this.db.prepare('DELETE FROM operations WHERE id = ?').run(operationId);
  }

  async send(operation: Operation, service: string, token: string, afterCommit?: () => void) {
    const response = await fetch(new URL('/operations', service), {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ id: operation.id, command: operation.command }),
    });
    if (response.status === 409) {
      const result = await response.json() as { code: string };
      this.db.prepare('UPDATE operations SET conflict = ? WHERE id = ?').run(result.code, operation.id);
      return result;
    }
    if (!response.ok) throw new Error(`Sync is unavailable (${response.status})`);
    const receipt = await response.json();
    afterCommit?.();
    this.acknowledge(operation.id);
    return receipt;
  }

  close() {
    this.db.close();
  }
}

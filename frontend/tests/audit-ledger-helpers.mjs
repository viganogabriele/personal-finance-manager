import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

import { LedgerArchive } from '../src/features/local-ledger/archive.ts';

export const csvHeader = 'DATA,TIPOLOGIA,DAL CONTO,AL CONTO/ALLA CATEGORIA,IMPORTO,VALUTA,IMPORTO 2,VALUTA 2,TAG,NOTE';

export function importFile(text, name = 'sintetico.csv') {
  return { id: createHash('sha256').update(text).digest('hex'), name, text };
}

export async function openLedger(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const archive = new LedgerArchive({
    async execAsync(sql) { db.exec(sql); },
    async getAllAsync(sql, ...params) { return db.prepare(sql).all(...params); },
    async runAsync(sql, ...params) { return db.prepare(sql).run(...params); },
  }, randomUUID);
  await archive.initialize();
  return { db, archive };
}

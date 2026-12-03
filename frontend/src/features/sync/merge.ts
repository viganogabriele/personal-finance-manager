import { backupColumns, backupTables, parseBackup, serializeBackup } from '../local-ledger/backup.ts';
import type { BackupRow, BackupTable, BackupTables } from '../local-ledger/backup.ts';

const rowKeys = {
  accounts: ['id'], categories: ['id'], movements: ['id'], movement_links: ['movement_id', 'link_id'],
  import_batches: ['id'], import_rows: ['batch_id', 'line'], reconciliations: ['id'], budgets: ['id'],
  savings_goals: ['id'], savings_allocations: ['movement_id'], people: ['id'], personal_loans: ['account_id'], reimbursement_shares: ['id'],
  reimbursement_receipts: ['payment_id', 'share_id'], payment_drafts: ['id'], merchant_rules: ['merchant_key'],
  recurrences: ['id'], occurrence_exceptions: ['recurrence_id', 'date'], preferences: ['key'], reference_rates: ['account_id'],
  account_valuations: ['account_id', 'date'],
} satisfies Record<BackupTable, readonly string[]>;

export class ArchiveMergeConflict extends Error {
  readonly tables: readonly BackupTable[];
  constructor(tables: readonly BackupTable[]) {
    super(tables.length ? 'Concurrent archive changes require review' : 'The merged archive could not preserve ledger invariants');
    this.tables = tables;
  }
}

const rowKey = (table: BackupTable, row: BackupRow) => JSON.stringify(rowKeys[table].map(column => row[column]));
const rowValue = (table: BackupTable, row?: BackupRow) => row && JSON.stringify(backupColumns[table].map(column => row[column]));
const byKey = (table: BackupTable, rows: BackupRow[]) => new Map(rows.map(row => [rowKey(table, row), row]));

export function isEmptyArchive(backup: string) {
  const tables = parseBackup(backup);
  return backupTables.every(table => tables[table].length === 0);
}

export function backupsEqual(first: string, second: string) {
  if (first === second) return true;
  const left = parseBackup(first);
  const right = parseBackup(second);
  return backupTables.every(table => {
    const rows = byKey(table, right[table]);
    return rows.size === left[table].length &&
      left[table].every(row => rowValue(table, row) === rowValue(table, rows.get(rowKey(table, row))));
  });
}

function hasExternalLinks(tables: BackupTables, movementId: string, draftId: string | number | null) {
  return tables.movement_links.some(row => row.movement_id === movementId)
    || tables.import_rows.some(row => row.movement_id === movementId)
    || tables.reconciliations.some(row => row.movement_id === movementId)
    || tables.savings_allocations.some(row => row.movement_id === movementId)
    || tables.reimbursement_shares.some(row => row.expense_id === movementId)
    || tables.reimbursement_receipts.some(row => row.payment_id === movementId)
    || tables.occurrence_exceptions.some(row => row.movement_id === movementId)
    || tables.payment_drafts.some(row => row.id !== draftId && row.movement_id === movementId);
}

function isEquivalentExpense(local: BackupRow, remote: BackupRow) {
  if (typeof local.payload !== 'string' || typeof remote.payload !== 'string' || local.tag !== remote.tag) return false;
  const { id: _local, ...first } = JSON.parse(local.payload);
  const { id: _remote, ...second } = JSON.parse(remote.payload);
  return first.type === 'expense' &&
    JSON.stringify(Object.entries(first).sort(([a], [b]) => a.localeCompare(b))) ===
      JSON.stringify(Object.entries(second).sort(([a], [b]) => a.localeCompare(b)));
}

function deduplicateDraftConfirmations(base: BackupTables, local: BackupTables, remote: BackupTables) {
  const originalDrafts = byKey('payment_drafts', base.payment_drafts);
  const remoteDrafts = byKey('payment_drafts', remote.payment_drafts);
  const originalIds = new Set(base.movements.map(row => row.id));
  const remoteIds = new Set(remote.movements.map(row => row.id));
  for (const draft of local.payment_drafts) {
    const key = rowKey('payment_drafts', draft);
    const original = originalDrafts.get(key);
    const confirmed = remoteDrafts.get(key);
    const losingId = draft.movement_id;
    const winningId = confirmed?.movement_id;
    // The branch that already reached the server owns the movement ID. Only
    // collapse two fresh, identical expenses without local dependent records.
    if (original?.status !== 'pending' || draft.status !== 'confirmed' || confirmed?.status !== 'confirmed'
        || typeof losingId !== 'string' || typeof winningId !== 'string' || losingId === winningId
        || originalIds.has(losingId) || originalIds.has(winningId) || remoteIds.has(losingId)
        || draft.details !== confirmed.details || hasExternalLinks(local, losingId, draft.id)) continue;
    const losing = local.movements.find(row => row.id === losingId);
    const winning = remote.movements.find(row => row.id === winningId);
    if (!losing || !winning || !isEquivalentExpense(losing, winning)) continue;
    draft.movement_id = winningId;
    local.movements = local.movements.filter(row => row.id !== losingId);
  }
}

export function mergeArchives(common: string, device: string, server: string) {
  const base = parseBackup(common);
  const local = parseBackup(device);
  const remote = parseBackup(server);
  deduplicateDraftConfirmations(base, local, remote);
  const merged = {} as BackupTables;
  const conflicts: BackupTable[] = [];
  for (const table of backupTables) {
    const original = byKey(table, base[table]);
    const current = byKey(table, local[table]);
    const received = byKey(table, remote[table]);
    const keys = new Set([...received.keys(), ...current.keys(), ...original.keys()]);
    const result: BackupRow[] = [];
    for (const key of keys) {
      const was = rowValue(table, original.get(key));
      const here = rowValue(table, current.get(key));
      const there = rowValue(table, received.get(key));
      if (here !== there && here !== was && there !== was) {
        conflicts.push(table);
        break;
      }
      const selected = here === was ? received.get(key) : current.get(key);
      if (selected) result.push(selected);
    }
    merged[table] = result;
  }
  if (conflicts.length) throw new ArchiveMergeConflict(conflicts);
  const backup = serializeBackup(merged);
  // Cross-table constraints (e.g. a repayment for a deleted expense) can fail
  // even when independently changed rows did not conflict.
  try { parseBackup(backup); }
  catch { throw new ArchiveMergeConflict([]); }
  return backup;
}

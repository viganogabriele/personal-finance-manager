import { movementCategoryIds, replaceCategory } from '../../domain/ledger/category-parts.ts';
import type { Movement } from '../../domain/ledger/ledger.ts';
import { postingFingerprint } from '../import-one-money/overlap.ts';
import { backupColumns, backupTables, parseBackup, serializeBackup } from '../local-ledger/backup.ts';
import type { BackupRow, BackupTable, BackupTables } from '../local-ledger/backup.ts';

const rowKeys = {
  spaces: ['id'], space_members: ['space_id', 'member_id'],
  accounts: ['id'], securities: ['id'], categories: ['id'], movements: ['id'], movement_links: ['movement_id', 'link_id'],
  import_batches: ['id'], import_rows: ['batch_id', 'line'], reconciliations: ['id'], budgets: ['id'],
  savings_goals: ['id'], savings_allocations: ['movement_id'], people: ['id'], personal_loans: ['account_id'], reimbursement_shares: ['id'],
  reimbursement_receipts: ['payment_id', 'share_id'], payment_drafts: ['id'], merchant_rules: ['merchant_key'],
  recurrences: ['id'], occurrence_exceptions: ['recurrence_id', 'date'], preferences: ['key'], reference_rates: ['account_id'],
  account_valuations: ['account_id', 'date'], forecast_scenarios: ['id'], broker_imports: ['fingerprint'],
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

/**
 * Two devices that create the same category (or person) while apart give it two ids, and names must be unique: the
 * merged archive would be refused. The copy that already reached the server keeps its id and its look; what this
 * device recorded with its own copy moves onto it.
 */
function adoptRemoteNames(base: BackupTables, local: BackupTables, remote: BackupTables) {
  const renamed = (table: 'categories' | 'people', identity: (row: BackupRow) => string) => {
    const known = new Set(base[table].map(row => row.id));
    const fresh = new Map(remote[table].filter(row => !known.has(row.id)).map(row => [identity(row), row]));
    const ids = new Map<unknown, BackupRow>();
    local[table] = local[table].map(row => {
      const twin = known.has(row.id) ? undefined : fresh.get(identity(row));
      if (!twin || twin.id === row.id || local[table].some(other => other.id === twin.id)) return row;
      ids.set(row.id, twin);
      return { ...twin };
    });
    return ids;
  };
  const categories = renamed('categories', row => JSON.stringify([row.type, row.name]));
  const people = renamed('people', row => String(row.name));
  const move = (rows: BackupRow[], column: string, ids: Map<unknown, BackupRow>) => rows.map(row =>
    ids.has(row[column]) ? { ...row, [column]: ids.get(row[column])!.id } : row);
  if (categories.size) {
    local.movements = local.movements.map(row => {
      if (typeof row.payload !== 'string') return row;
      const movement = JSON.parse(row.payload) as Movement;
      if (movement.type !== 'expense' && movement.type !== 'income') return row;
      // Parts of a split movement (P7-02) move onto the twin as well.
      let changed = movement;
      for (const id of movementCategoryIds(movement)) {
        const twin = categories.get(id);
        if (twin) changed = replaceCategory(changed, id, String(twin.id));
      }
      if (changed === movement) return row;
      return { ...row, category_id: changed.categoryId ?? null, payload: JSON.stringify(changed) };
    });
    local.budgets = move(local.budgets, 'category_id', categories).map(row => ({
      ...row, id: JSON.stringify([row.month, row.currency, row.category_id]),
    }));
    local.merchant_rules = move(local.merchant_rules, 'category_id', categories);
  }
  if (people.size) {
    const shareIds = new Map<unknown, string>();
    local.reimbursement_shares = local.reimbursement_shares.map(row => {
      const twin = people.get(row.person_id);
      if (!twin) return row;
      const nextId = JSON.stringify([row.expense_id, twin.id]);
      shareIds.set(row.id, nextId);
      return { ...row, id: nextId, person_id: twin.id };
    });
    if (shareIds.size) {
      local.reimbursement_receipts = local.reimbursement_receipts.map(row =>
        shareIds.has(row.share_id) ? { ...row, share_id: shareIds.get(row.share_id)! } : row);
    }
    local.personal_loans = move(local.personal_loans, 'person_id', people);
  }
  for (const row of local.preferences) {
    if (row.key === 'interest_categories') {
      const ids = String(row.value).split(',').map(id => categories.get(id)?.id ?? id);
      row.value = [...new Set(ids)].join(',');
    } else if (row.key === 'last_category_expense' || row.key === 'last_category_income') {
      row.value = categories.get(row.value)?.id ?? row.value;
    } else if (row.key === 'reimbursement_person') {
      row.value = people.get(row.value)?.id ?? row.value;
    }
  }
}

// These amounts inherit the account currency instead of storing their own code.
function checkCurrencyChanges(base: BackupTables, changed: BackupTables, other: BackupTables) {
  const prior = byKey('accounts', base.accounts);
  const opposite = byKey('accounts', other.accounts);
  const affected = new Set(changed.accounts.filter(row => {
    const key = rowKey('accounts', row);
    return prior.has(key) && prior.get(key)?.currency !== row.currency && opposite.get(key)?.currency !== row.currency;
  }).map(row => row.id));
  if (!affected.size) return;
  for (const table of ['account_valuations', 'recurrences', 'savings_goals', 'reconciliations', 'forecast_scenarios', 'securities'] as const) {
    const original = byKey(table, base[table]);
    for (const row of other[table]) {
      if (affected.has(row.account_id) && rowValue(table, row) !== rowValue(table, original.get(rowKey(table, row)))) {
        throw new ArchiveMergeConflict([table]);
      }
    }
  }
  const rules = new Set(other.recurrences.filter(row => affected.has(row.account_id)).map(row => row.id));
  const exceptions = byKey('occurrence_exceptions', base.occurrence_exceptions);
  for (const row of other.occurrence_exceptions) {
    const old = exceptions.get(rowKey('occurrence_exceptions', row));
    if (rules.has(row.recurrence_id) && row.amount_minor != null && old?.amount_minor !== row.amount_minor) {
      throw new ArchiveMergeConflict(['occurrence_exceptions']);
    }
  }
  const drafts = byKey('payment_drafts', base.payment_drafts);
  for (const row of other.payment_drafts) {
    if (row.status !== 'pending' || drafts.get(rowKey('payment_drafts', row))?.details === row.details) continue;
    const details = JSON.parse(String(row.details));
    if (details.amount && affected.has(details.accountId)) throw new ArchiveMergeConflict(['payment_drafts']);
  }
}

// A reconciliation sets a balance. Its adjustment is not an independent deposit.
function checkReconciliations(base: BackupTables, local: BackupTables, remote: BackupTables) {
  const known = new Set(base.reconciliations.map(row => row.id));
  const day = (row: BackupRow) => JSON.stringify([row.account_id, row.date]);
  const additions = new Map<string, Set<BackupRow['id']>>();
  for (const row of remote.reconciliations) {
    if (known.has(row.id) || !row.adjustment_minor) continue;
    const ids = additions.get(day(row)) ?? new Set();
    ids.add(row.id);
    additions.set(day(row), ids);
  }
  for (const row of local.reconciliations) {
    const ids = additions.get(day(row));
    if (ids && !known.has(row.id) && row.adjustment_minor && !ids.has(row.id)) {
      throw new ArchiveMergeConflict(['reconciliations']);
    }
  }
}

function checkImportedPostings(base: BackupTables, local: BackupTables, remote: BackupTables) {
  const known = new Set(base.movements.map(row => row.id));
  const additions = (tables: BackupTables) => tables.import_rows.filter(row =>
    row.state === 'recorded' && row.movement_id !== null && !known.has(row.movement_id));
  const posted = new Map<string, Set<BackupRow['movement_id']>>();
  for (const row of additions(remote)) {
    const key = postingFingerprint(String(row.fingerprint));
    const ids = posted.get(key) ?? new Set();
    ids.add(row.movement_id);
    posted.set(key, ids);
  }
  for (const row of additions(local)) {
    const ids = posted.get(postingFingerprint(String(row.fingerprint)));
    if (ids && !ids.has(row.movement_id)) throw new ArchiveMergeConflict(['import_rows']);
  }
}

export function mergeArchives(common: string, device: string, server: string) {
  const base = parseBackup(common);
  const local = parseBackup(device);
  const remote = parseBackup(server);
  checkImportedPostings(base, local, remote);
  checkReconciliations(base, local, remote);
  checkCurrencyChanges(base, local, remote);
  checkCurrencyChanges(base, remote, local);
  adoptRemoteNames(base, local, remote);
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
      // A setting changed on both sides is not worth stopping the sync (every new expense rewrites "last category"):
      // this device keeps its own value.
      if (here !== there && here !== was && there !== was && table !== 'preferences') {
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

/**
 * P8-01: rows changed differently on both sides since the common copy (what makes mergeArchives stop).
 * `keep` chooses a side for exactly those rows and returns both copies adjusted so that the merge goes through:
 * 'device' writes this device's rows over the server's, 'server' takes the server's rows. Nothing else changes.
 */
export function resolveRowConflicts(common: string, device: string, server: string, keep: 'device' | 'server') {
  const base = parseBackup(common);
  const local = parseBackup(device);
  const remote = parseBackup(server);
  let rows = 0;
  for (const table of backupTables) {
    const original = byKey(table, base[table]);
    const current = byKey(table, local[table]);
    const received = byKey(table, remote[table]);
    for (const key of new Set([...received.keys(), ...current.keys()])) {
      const was = rowValue(table, original.get(key));
      const here = rowValue(table, current.get(key));
      const there = rowValue(table, received.get(key));
      if (here === there || here === was || there === was) continue;
      rows += 1;
      const winner = keep === 'device' ? current.get(key) : received.get(key);
      const target = keep === 'device' ? remote : local;
      target[table] = target[table].filter(row => rowKey(table, row) !== key);
      if (winner) target[table].push({ ...winner });
    }
  }
  return { device: serializeBackup(local), server: serializeBackup(remote), rows };
}

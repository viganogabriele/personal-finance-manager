import { validateScenario } from '../../domain/ledger/scenarios.ts';
import type { ScenarioItem } from '../../domain/ledger/scenarios.ts';
import { assertCategoryParts, movementCategoryIds } from '../../domain/ledger/category-parts.ts';
import { parseAccountingDate } from '../../domain/ledger/accounting-date.ts';
import { validateOccurrenceException, validateRecurrence } from '../../domain/ledger/forecast.ts';
import type { Recurrence, OccurrenceException } from '../../domain/ledger/forecast.ts';
import { calculateBalances } from '../../domain/ledger/ledger.ts';
import type { LedgerAccount, Movement } from '../../domain/ledger/ledger.ts';
import { moneyFromMinorUnits, parseCurrencyCode } from '../../domain/ledger/money.ts';
import { merchantKey } from '../../domain/ledger/merchant-rule.ts';
import { validateDraft } from '../../domain/ledger/payment-draft.ts';
import { parseMonth, parseReferenceQuote } from '../../domain/ledger/planning.ts';
import { parsePreference } from '../../domain/ledger/preferences.ts';
import { assertReimbursements, parseReimbursementTreatment } from '../../domain/ledger/reimbursements.ts';

export const backupColumns = {
  // P8-01: spaces must stay before accounts (accounts.space_id references spaces).
  spaces: ['id', 'name', 'kind', 'created_at', 'archived'],
  space_members: ['space_id', 'member_id', 'label', 'role', 'status', 'created_at'],
  accounts: ['id', 'name', 'currency', 'type', 'archived', 'opened_on', 'kind', 'include_in_total', 'favorite', 'sort_order', 'description', 'icon', 'color', 'matures_on', 'maturity_minor', 'space_id'],
  // P8-04: securities must stay after accounts and before movements (movements.security_id references securities).
  securities: ['id', 'account_id', 'isin', 'name', 'ticker', 'currency', 'quantity_micros', 'last_price_minor', 'last_price_date', 'price_source', 'archived', 'last_price_micros', 'price_origin'],
  categories: ['id', 'name', 'type', 'icon', 'color', 'archived', 'sort_order'],
  movements: ['id', 'account_id', 'other_account_id', 'category_id', 'payload', 'tag', 'revision', 'created_by', 'security_id'],
  movement_links: ['movement_id', 'link_id'],
  import_batches: ['id', 'filename', 'created_at'],
  import_rows: ['batch_id', 'line', 'state', 'fingerprint', 'source', 'movement_id'],
  reconciliations: ['id', 'account_id', 'date', 'declared_minor', 'adjustment_minor', 'movement_id'],
  budgets: ['id', 'month', 'currency', 'category_id', 'limit_minor', 'ends_month'],
  savings_goals: ['id', 'name', 'account_id', 'target_minor'],
  savings_allocations: ['goal_id', 'movement_id'],
  people: ['id', 'name', 'preferred_treatment', 'color'],
  personal_loans: ['account_id', 'person_id'],
  reimbursement_shares: ['id', 'expense_id', 'person_id', 'minor_units', 'treatment'],
  reimbursement_receipts: ['payment_id', 'share_id', 'minor_units'],
  // Receipt drafts use the same columns as earlier drafts. Photos live in a local-only table.
  payment_drafts: ['id', 'source', 'external_id', 'original', 'details', 'created_at', 'status', 'movement_id'],
  merchant_rules: ['merchant_key', 'label', 'category_id'],
  recurrences: ['id', 'account_id', 'name', 'kind', 'frequency', 'starts_on', 'amount_minor', 'estimated', 'subscription_months', 'ends_before', 'recurrence_ends_before', 'cadence'],
  occurrence_exceptions: ['recurrence_id', 'date', 'amount_minor', 'skipped', 'movement_id'],
  preferences: ['key', 'value'],
  reference_rates: ['account_id', 'date', 'currency', 'units_per_eur', 'source'],
  // Must stay after accounts: it references them.
  account_valuations: ['account_id', 'date', 'value_minor'],
  // P2-03, after accounts too. Version 22.
  forecast_scenarios: ['id', 'name', 'account_id', 'details'],
  // P8-04, after accounts and securities: rows of a broker file already applied. Version 25.
  broker_imports: ['fingerprint', 'account_id', 'security_id', 'movement_id'],
} as const;

export type BackupTable = keyof typeof backupColumns;
export const backupTables = Object.keys(backupColumns) as BackupTable[];
type BackupValue = string | number | null;
export type BackupRow = Record<string, BackupValue>;
export type BackupTables = Record<BackupTable, BackupRow[]>;

const accountDefaults: Record<string, BackupValue> = {
  kind: null, include_in_total: 1, favorite: 0, sort_order: null, description: null, icon: null, color: null,
};

const investmentAccountColumns = ['matures_on', 'maturity_minor'];

/** Whether a stored movement is split across categories; a malformed payload is left to the row checks, which refuse it. */
function hasCategoryParts(row: BackupRow) {
  if (typeof row.payload !== 'string') return false;
  try {
    const payload: unknown = JSON.parse(row.payload);
    return typeof payload === 'object' && payload !== null && 'categoryParts' in payload;
  } catch {
    return false;
  }
}

export function serializeBackup(tables: BackupTables) {
  // Version 25 (P8-04 fixes) only when a price has six decimals or a broker file was imported.
  if (tables.broker_imports.length > 0 || tables.securities.some(row => row.last_price_micros != null || row.price_origin != null)) {
    return JSON.stringify({ format: 'quadra-local-archive', version: 25, tables }, null, 2);
  }
  const { broker_imports: _imports, ...withoutImports } = tables;
  return serializeBefore25({
    ...withoutImports,
    securities: tables.securities.map(({ last_price_micros: _micros, price_origin: _origin, ...row }) => row),
  } as unknown as BackupTables);
}

function serializeBefore25(tables: BackupTables) {
  // Version 24 (P8-04) only when securities or movement security links are present.
  if (tables.securities.length > 0 || tables.movements.some(row => row.security_id != null)) {
    return JSON.stringify({ format: 'quadra-local-archive', version: 24, tables }, null, 2);
  }
  const { securities: _sec, ...withoutSecurities } = tables;
  const before24 = {
    ...withoutSecurities,
    movements: tables.movements.map(({ security_id: _sid, ...row }) => row),
  } as unknown as BackupTables;
  return serializeBefore24(before24);
}

function serializeBefore24(tables: BackupTables) {
  // Version 23 (P8-01) only when shared spaces or creator attribution are present.
  if (tables.spaces.length > 0 || tables.space_members.length > 0
      || tables.accounts.some(row => row.space_id != null)
      || tables.movements.some(row => row.created_by != null)) {
    return JSON.stringify({ format: 'quadra-local-archive', version: 23, tables }, null, 2);
  }
  const { spaces: _s, space_members: _sm, ...withoutSpaces } = tables;
  const legacy = {
    ...withoutSpaces,
    accounts: tables.accounts.map(({ space_id: _sid, ...row }) => row),
    movements: tables.movements.map(({ created_by: _cb, ...row }) => row),
  } as unknown as BackupTables;
  return serializeBefore23(legacy);
}

function serializeBefore23(tables: BackupTables) {
  // Version 22 (P2-03) only when a forecast scenario is saved; older formats have no such table.
  if (tables.forecast_scenarios.length > 0) {
    return JSON.stringify({ format: 'quadra-local-archive', version: 22, tables }, null, 2);
  }
  const { forecast_scenarios: _none, ...rest } = tables;
  return serializeBefore22(rest as unknown as BackupTables);
}

function serializeBefore22(tables: BackupTables) {
  // Version 21 (P7-02) only when a movement is split across categories: an older client would drop the parts silently.
  if (tables.movements.some(hasCategoryParts)) {
    return JSON.stringify({ format: 'quadra-local-archive', version: 21, tables }, null, 2);
  }
  return serializeBefore21(tables);
}

function serializeBefore21(tables: BackupTables) {
  // Version 20 (Investimenti) only when a valuation or a maturity exists: otherwise the older format stays readable by older clients.
  if (tables.account_valuations.length > 0 || tables.accounts.some(row => investmentAccountColumns.some(column => row[column] != null))) {
    return JSON.stringify({ format: 'quadra-local-archive', version: 20, tables }, null, 2);
  }
  return serializeBefore20({
    ...tables,
    accounts: tables.accounts.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => !investmentAccountColumns.includes(key)))),
  });
}

function serializeBefore20(tables: BackupTables) {
  const { account_valuations: _empty, ...base } = tables;
  tables = base as unknown as BackupTables;
  if (tables.payment_drafts.some(row => row.source === 'receipt') ||
      tables.movements.some(row => typeof row.payload === 'string' && JSON.parse(row.payload).merchant !== undefined)) {
    return JSON.stringify({ format: 'quadra-local-archive', version: 19, tables }, null, 2);
  }
  if (tables.recurrences.some(row => row.cadence != null)) {
    return JSON.stringify({ format: 'quadra-local-archive', version: 18, tables }, null, 2);
  }
  // Older formats have no cadence column: drop it while no rule uses it.
  return serializeBefore18({ ...tables, recurrences: tables.recurrences.map(({ cadence, ...row }) => row) });
}

function serializeBefore18(tables: BackupTables) {
  if (tables.budgets.some(row => row.ends_month !== null)) {
    return JSON.stringify({ format: 'quadra-local-archive', version: 17, tables }, null, 2);
  }
  tables = { ...tables, budgets: tables.budgets.map(({ ends_month, ...row }) => row) };
  if (tables.reference_rates.length) return JSON.stringify({ format: 'quadra-local-archive', version: 16, tables }, null, 2);
  const { reference_rates: _cached, ...legacyTables } = tables;
  if (tables.categories.some(row => row.sort_order !== 0)) {
    return JSON.stringify({ format: 'quadra-local-archive', version: 15, tables: legacyTables }, null, 2);
  }
  tables = { ...tables, categories: tables.categories.map(({ sort_order, ...row }) => row) };
  if (tables.accounts.some(row => Object.entries(accountDefaults).some(([key, value]) => (row[key] ?? value) !== value))) {
    return JSON.stringify({ format: 'quadra-local-archive', version: 14, tables: { ...legacyTables, categories: tables.categories } }, null, 2);
  }
  tables = { ...tables, accounts: tables.accounts.map(row => Object.fromEntries(
    Object.entries(row).filter(([key]) => !(key in accountDefaults)),
  )) };
  if (tables.preferences.length > 0 || tables.people.some(row => row.color !== null)) {
    return JSON.stringify({ format: 'quadra-local-archive', version: 13, tables: { ...legacyTables, categories: tables.categories, accounts: tables.accounts } }, null, 2);
  }
  // Keep the existing formats readable by older clients while nothing needs the newer columns and tables.
  const { preferences, reference_rates, ...rest } = tables;
  const people = tables.people.map(({ color, ...row }) => row);
  if (tables.categories.some(row => row.archived === 1)) {
    return JSON.stringify({ format: 'quadra-local-archive', version: 12, tables: { ...rest, people } }, null, 2);
  }
  const categories = tables.categories.map(({ archived, ...row }) => row);
  return JSON.stringify({ format: 'quadra-local-archive', version: 11, tables: { ...rest, people, categories } }, null, 2);
}

function fail(): never {
  throw new Error('Backup contains invalid data');
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail();
  return value as Record<string, unknown>;
}

function text(value: unknown) {
  if (typeof value !== 'string') fail();
  return value;
}

function identifier(value: unknown) {
  const id = text(value);
  if (id.trim() === '') fail();
  return id;
}

function integer(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) fail();
  return value;
}

function assertUnique(keys: Set<string>, id: string) {
  if (keys.has(id)) fail();
  keys.add(id);
}

const planningTables = new Set<BackupTable>(['budgets', 'savings_goals', 'savings_allocations']);

const reimbursementTables = new Set<BackupTable>(['people', 'reimbursement_shares', 'reimbursement_receipts']);

function readBackupTables(value: unknown, version: number) {
  const input = object(value);
  const tables = {} as BackupTables;
  for (const table of backupTables) {
    const absentFromVersion = (version === 1 && planningTables.has(table))
      || (version < 3 && reimbursementTables.has(table)) || (version < 4 && table === 'payment_drafts')
      || (version < 16 && table === 'reference_rates') || (version < 6 && table === 'merchant_rules')
      || (version < 9 && table === 'personal_loans') || (version < 13 && table === 'preferences')
      || (version < 20 && table === 'account_valuations') || (version < 22 && table === 'forecast_scenarios')
      || (version < 23 && (table === 'spaces' || table === 'space_members'))
      || (version < 24 && table === 'securities')
      || (version < 25 && table === 'broker_imports')
      || (version < 7 && (table === 'recurrences' || table === 'occurrence_exceptions'));
    const rows = absentFromVersion ? [] : input[table];
    if (!Array.isArray(rows)) fail();
    tables[table] = rows.map(row => {
      const parsed = object(row);
      if (version < 19 && table === 'payment_drafts' && parsed.source === 'receipt') fail();
      if (version < 21 && table === 'movements' && hasCategoryParts(parsed as BackupRow)) fail();
      return Object.fromEntries(backupColumns[table].map(column => {
        if (version < 5 && (column === 'preferred_treatment' || column === 'treatment')) return [column, 'shared'];
        if (version < 8 && (column === 'subscription_months' || column === 'ends_before')) return [column, null];
        if (version < 11 && column === 'recurrence_ends_before') return [column, null];
        if (version < 18 && column === 'cadence') return [column, null];
        if (version < 10 && table === 'categories' && (column === 'icon' || column === 'color')) return [column, null];
        if (version < 12 && table === 'categories' && column === 'archived') return [column, 0];
        if (version < 13 && table === 'people' && column === 'color') return [column, null];
        if (version < 20 && table === 'accounts' && investmentAccountColumns.includes(column)) return [column, null];
        if (version < 23 && table === 'accounts' && column === 'space_id') return [column, null];
        if (version < 23 && table === 'movements' && column === 'created_by') return [column, null];
        if (version < 24 && table === 'movements' && column === 'security_id') return [column, null];
        if (version < 25 && table === 'securities' && (column === 'last_price_micros' || column === 'price_origin')) return [column, null];
        if (version < 14 && table === 'accounts' && column in accountDefaults) return [column, accountDefaults[column]];
        if (version < 15 && table === 'categories' && column === 'sort_order') return [column, 0];
        if (version < 17 && table === 'budgets' && column === 'ends_month') return [column, null];
        const field = parsed[column];
        if (field !== null && typeof field !== 'string' && typeof field !== 'number') fail();
        return [column, field];
      }));
    });
  }
  // Before version 17 every row was a single month: each now lasts until the next row of the same limit.
  if (version < 17) chainBudgets(tables.budgets);
  return tables;
}

function chainBudgets(rows: BackupRow[]) {
  for (const row of rows) {
    if (typeof row.month !== 'string') continue;
    const later = rows.filter(other => typeof other.month === 'string' && other.month > (row.month as string)
      && other.currency === row.currency && other.category_id === row.category_id);
    row.ends_month = later.length ? later.map(other => other.month as string).sort()[0] : null;
  }
}

function validateRows(tables: BackupTables) {
  const spaceIds = new Set<string>();
  for (const row of tables.spaces) {
    const id = identifier(row.id);
    identifier(row.name);
    if (row.kind !== 'personal' && row.kind !== 'shared') fail();
    if (!Number.isFinite(Date.parse(text(row.created_at)))) fail();
    const archived = integer(row.archived);
    if (archived !== 0 && archived !== 1) fail();
    assertUnique(spaceIds, id);
  }
  const spaceMemberKeys = new Set<string>();
  for (const row of tables.space_members) {
    const spaceId = identifier(row.space_id);
    const memberId = identifier(row.member_id);
    identifier(row.label);
    if (!spaceIds.has(spaceId)) fail();
    if (row.role !== 'owner' && row.role !== 'editor' && row.role !== 'viewer') fail();
    if (row.status !== 'active' && row.status !== 'invited' && row.status !== 'revoked') fail();
    if (!Number.isFinite(Date.parse(text(row.created_at)))) fail();
    assertUnique(spaceMemberKeys, JSON.stringify([spaceId, memberId]));
  }

  const accounts = new Map<string, LedgerAccount>();
  for (const row of tables.accounts) {
    const id = identifier(row.id);
    const archived = integer(row.archived);
    if (accounts.has(id) || (archived !== 0 && archived !== 1)) fail();
    if (row.type !== 'asset' && row.type !== 'liability' && row.type !== 'unclassified') fail();
    if (row.space_id !== null && !spaceIds.has(identifier(row.space_id))) fail();
    accounts.set(id, {
      id, name: identifier(row.name), type: row.type, archived: archived === 1,
      currency: parseCurrencyCode(text(row.currency)),
      spaceId: row.space_id === null ? null : identifier(row.space_id),
      openedOn: row.opened_on === null ? undefined : parseAccountingDate(text(row.opened_on)),
    });
  }

  for (const row of tables.accounts) {
    if (row.matures_on !== null) parseAccountingDate(text(row.matures_on));
    if (row.maturity_minor !== null && integer(row.maturity_minor) < 0) fail();
  }
  const securityAccounts = new Map<string, string>();
  for (const row of tables.securities) {
    const id = identifier(row.id);
    if (securityAccounts.has(id)) fail();
    const accountId = identifier(row.account_id);
    securityAccounts.set(id, accountId);
    if (!accounts.has(accountId)) fail();
    identifier(row.isin);
    identifier(row.name);
    if (row.ticker !== null) text(row.ticker);
    parseCurrencyCode(text(row.currency));
    if (integer(row.quantity_micros) < 0) fail();
    if (row.last_price_minor !== null && integer(row.last_price_minor) < 0) fail();
    if (row.last_price_micros !== null && integer(row.last_price_micros) < 0) fail();
    if (row.price_origin !== null && row.price_origin !== 'broker') fail();
    if (row.last_price_date !== null) parseAccountingDate(text(row.last_price_date));
    if (row.price_source !== null && row.price_source !== 'manual' && row.price_source !== 'twelvedata' && row.price_source !== 'eodhd') fail();
    const archived = integer(row.archived);
    if (archived !== 0 && archived !== 1) fail();
  }
  const scenarioIds = new Set<string>();
  for (const row of tables.forecast_scenarios) {
    const id = identifier(row.id);
    assertUnique(scenarioIds, id);
    const details = object(JSON.parse(text(row.details)));
    try {
      validateScenario({ id, name: text(row.name), accountId: identifier(row.account_id), items: details.items as ScenarioItem[],
        removed: details.removed as string[] }, accounts);
    } catch {
      fail();
    }
  }
  const valuationKeys = new Set<string>();
  for (const row of tables.account_valuations) {
    const id = identifier(row.account_id);
    if (!accounts.has(id) || integer(row.value_minor) < 0) fail();
    assertUnique(valuationKeys, JSON.stringify([id, parseAccountingDate(text(row.date))]));
  }

  const rateAccounts = new Set<string>();
  for (const row of tables.reference_rates) {
    const id = identifier(row.account_id);
    if (row.source !== 'manual' || accounts.get(id)?.currency !== row.currency) fail();
    assertUnique(rateAccounts, id);
    parseReferenceQuote(text(row.date), text(row.currency), text(row.units_per_eur), 'manual');
  }

  const categories = new Map<string, string>();
  const categoryNames = new Set<string>();
  for (const row of tables.categories) {
    const id = identifier(row.id);
    if (categories.has(id) || (row.type !== 'expense' && row.type !== 'income')) fail();
    if (integer(row.sort_order) < 0) fail();
    if (row.archived !== 0 && row.archived !== 1) fail();
    if (row.icon !== null && (typeof row.icon !== 'string' || !/^[A-Za-z_]{1,40}$/.test(row.icon))) fail();
    if (row.color !== null && (typeof row.color !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(row.color))) fail();
    assertUnique(categoryNames, JSON.stringify([row.type, identifier(row.name)]));
    categories.set(id, row.type);
  }

  const movements = new Map<string, Movement>();
  for (const row of tables.movements) {
    const data = object(JSON.parse(text(row.payload)));
    if (data.merchant !== undefined) text(data.merchant);
    const movement = data as unknown as Movement;
    const id = identifier(row.id);
    if (movements.has(id) || movement.id !== id || integer(row.revision) < 0) fail();
    if (data.note !== undefined) text(data.note);
    // A dividend or coupon points at a security of the backup: a dangling link would fail later as a raw SQLite error.
    if (row.security_id !== null && !securityAccounts.has(identifier(row.security_id))) fail();
    text(row.tag);
    if (movement.type === 'transfer') {
      if (row.account_id !== movement.fromAccountId || row.other_account_id !== movement.toAccountId || row.category_id !== null) fail();
    } else {
      if (row.account_id !== movement.accountId || row.other_account_id !== null) fail();
      const category = 'categoryId' in movement ? movement.categoryId : undefined;
      if (row.category_id !== (category ?? null)) fail();
      if (category !== undefined && categories.get(identifier(category)) !== movement.type) fail();
      try {
        assertCategoryParts(movement);
      } catch {
        fail();
      }
      for (const id of movementCategoryIds(movement)) if (categories.get(id) !== movement.type) fail();
    }
    movements.set(id, movement);
  }
  calculateBalances([...accounts.values()], [...movements.values()]);

  const brokerRows = new Set<string>();
  for (const row of tables.broker_imports) {
    assertUnique(brokerRows, identifier(row.fingerprint));
    const accountId = identifier(row.account_id);
    if (!accounts.has(accountId)) fail();
    if (row.security_id !== null && securityAccounts.get(identifier(row.security_id)) !== accountId) fail();
    if (row.movement_id !== null && !movements.has(identifier(row.movement_id))) fail();
  }

  const links = new Set<string>();
  for (const row of tables.movement_links) {
    if (!movements.has(identifier(row.movement_id))) fail();
    assertUnique(links, JSON.stringify([row.movement_id, identifier(row.link_id)]));
  }
  const batches = new Set<string>();
  for (const row of tables.import_batches) {
    const id = identifier(row.id);
    if (!/^[a-f0-9]{64}$/.test(id) || !Number.isFinite(Date.parse(text(row.created_at)))) fail();
    identifier(row.filename);
    assertUnique(batches, id);
  }
  const sources = new Set<string>();
  const importedMovements = new Set<string>();
  for (const row of tables.import_rows) {
    const batch = identifier(row.batch_id);
    const line = integer(row.line);
    if (!batches.has(batch) || line < 2 || !['recorded', 'invalid', 'review', 'undone'].includes(text(row.state))) fail();
    assertUnique(sources, JSON.stringify([batch, line]));
    if (object(JSON.parse(text(row.source))).line !== line) fail();
    if (row.fingerprint !== null && !Array.isArray(JSON.parse(text(row.fingerprint)))) fail();
    if (row.state === 'recorded' && row.fingerprint === null) fail();
    if (row.movement_id !== null) {
      const id = identifier(row.movement_id);
      if (row.state !== 'recorded' || !movements.has(id)) fail();
      assertUnique(importedMovements, id);
    }
  }

  const comparisons = new Set<string>();
  const comparedMovements = new Set<string>();
  for (const row of tables.reconciliations) {
    assertUnique(comparisons, identifier(row.id));
    const account = accounts.get(identifier(row.account_id));
    if (!account) fail();
    const date = parseAccountingDate(text(row.date));
    moneyFromMinorUnits(integer(row.declared_minor), account.currency);
    const adjustment = moneyFromMinorUnits(integer(row.adjustment_minor), account.currency);
    if (row.movement_id === null) {
      if (adjustment.minorUnits !== 0) fail();
      continue;
    }
    const id = identifier(row.movement_id);
    assertUnique(comparedMovements, id);
    const movement = movements.get(id);
    if (!movement || movement.type === 'transfer' || movement.accountId !== account.id || movement.date !== date) fail();
    // "Bilancio" can book the difference as an expense (a lower real balance) or an income (a higher one): both keep a
    // positive amount, so the expense is the opposite of the adjustment.
    const expected = movement.type === 'expense' ? -adjustment.minorUnits : adjustment.minorUnits;
    if (movement.amount.minorUnits !== expected) fail();
  }

  const budgets = new Set<string>();
  for (const row of tables.budgets) {
    const month = parseMonth(text(row.month));
    const currency = parseCurrencyCode(text(row.currency));
    const category = row.category_id === null ? null : identifier(row.category_id);
    if (category !== null && categories.get(category) !== 'expense') fail();
    if (integer(row.limit_minor) <= 0 || row.id !== JSON.stringify([month, currency, category])) fail();
    if (row.ends_month !== null && parseMonth(text(row.ends_month)) <= month) fail();
    assertUnique(budgets, identifier(row.id));
  }
  const goals = new Map<string, string>();
  for (const row of tables.savings_goals) {
    const id = identifier(row.id);
    const accountId = identifier(row.account_id);
    identifier(row.name);
    if (!accounts.has(accountId) || goals.has(id) || integer(row.target_minor) <= 0) fail();
    goals.set(id, accountId);
  }
  const allocations = new Set<string>();
  for (const row of tables.savings_allocations) {
    const id = identifier(row.movement_id);
    const accountId = goals.get(identifier(row.goal_id));
    const movement = movements.get(id);
    if (!accountId || movement?.type !== 'transfer' || movement.toAccountId !== accountId) fail();
    assertUnique(allocations, id);
  }

  const personIds = new Set<string>();
  const personNames = new Set<string>();
  const people = tables.people.map(row => {
    const id = identifier(row.id);
    const name = identifier(row.name);
    assertUnique(personIds, id);
    assertUnique(personNames, name);
    if (row.color !== null && (typeof row.color !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(row.color))) fail();
    return { id, name, preferred_treatment: parseReimbursementTreatment(row.preferred_treatment) };
  });
  const debtAccounts = new Set<string>();
  for (const row of tables.personal_loans) {
    const id = identifier(row.account_id);
    assertUnique(debtAccounts, id);
    const type = accounts.get(id)?.type;
    if ((type !== 'liability' && type !== 'asset') || !personIds.has(identifier(row.person_id))) fail();
    const opening = movements.get(id);
    if (opening?.type === 'opening') {
      if (opening.accountId !== id || opening.amount.minorUnits * (type === 'liability' ? -1 : 1) <= 0) fail();
    } else if (opening?.type !== 'transfer' || (type === 'liability' ? opening.fromAccountId : opening.toAccountId) !== id) {
      fail();
    }
  }
  const shareIds = new Set<string>();
  const shares = tables.reimbursement_shares.map(row => {
    const id = identifier(row.id);
    const expense_id = identifier(row.expense_id);
    const person_id = identifier(row.person_id);
    assertUnique(shareIds, id);
    if (id !== JSON.stringify([expense_id, person_id])) fail();
    return { id, expense_id, person_id, minor_units: integer(row.minor_units), treatment: parseReimbursementTreatment(row.treatment) };
  });
  const receiptKeys = new Set<string>();
  const receipts = tables.reimbursement_receipts.map(row => {
    const payment_id = identifier(row.payment_id);
    const share_id = identifier(row.share_id);
    assertUnique(receiptKeys, JSON.stringify([payment_id, share_id]));
    return { payment_id, share_id, minor_units: integer(row.minor_units) };
  });
  assertReimbursements([...movements.values()], { people, shares, receipts });

  const drafts = new Set<string>();
  const draftKeys = new Set<string>();
  const draftMovements = new Set<string>();
  for (const row of tables.payment_drafts) {
    assertUnique(drafts, identifier(row.id));
    if (row.source !== 'manual' && row.source !== 'wallet' && row.source !== 'receipt') fail();
    assertUnique(draftKeys, JSON.stringify([row.source, identifier(row.external_id)]));
    if (!Number.isFinite(Date.parse(text(row.created_at)))) fail();
    for (const raw of [row.original, row.details]) {
      const details = object(JSON.parse(text(raw)));
      const amount = details.amount === null ? null : object(details.amount);
      if (details.cardAlias !== undefined) text(details.cardAlias);
      if (details.reportedAmount !== undefined) text(details.reportedAmount);
      if (details.tag !== undefined) text(details.tag);
      if (details.reportedCurrency !== undefined) text(details.reportedCurrency);
      validateDraft({
        date: details.date === null ? null : parseAccountingDate(text(details.date)),
        accountId: details.accountId === null ? null : identifier(details.accountId),
        merchant: text(details.merchant), note: text(details.note), category: text(details.category),
        amount: amount === null ? null : moneyFromMinorUnits(integer(amount.minorUnits), parseCurrencyCode(text(amount.currency))),
      });
    }
    if (row.status === 'confirmed' || row.status === 'matched') {
      const id = identifier(row.movement_id);
      if (movements.get(id)?.type !== 'expense') fail();
      assertUnique(draftMovements, id);
    } else if ((row.status !== 'pending' && row.status !== 'discarded') || row.movement_id !== null) fail();
  }

  const rules = new Set<string>();
  for (const row of tables.merchant_rules) {
    const key = identifier(row.merchant_key);
    assertUnique(rules, key);
    if (key !== merchantKey(identifier(row.label)) || categories.get(identifier(row.category_id)) !== 'expense') fail();
  }

  const recurrences = new Map<string, Recurrence>();
  for (const row of tables.recurrences) {
    const rule = row as unknown as Recurrence;
    if (recurrences.has(identifier(rule.id))) fail();
    validateRecurrence(rule, accounts.get(identifier(rule.account_id)));
    recurrences.set(rule.id, rule);
  }
  const occurrences = new Set<string>();
  const linkedMovements = new Set<string>();
  for (const row of tables.occurrence_exceptions) {
    const exception = row as unknown as OccurrenceException;
    const rule = recurrences.get(identifier(exception.recurrence_id));
    if (!rule) fail();
    assertUnique(occurrences, JSON.stringify([rule.id, exception.date]));
    if (exception.movement_id !== null) assertUnique(linkedMovements, identifier(exception.movement_id));
    validateOccurrenceException(exception, rule, movements.get(exception.movement_id ?? ''));
  }

  const preferenceKeys = new Set<string>();
  for (const row of tables.preferences) {
    const key = identifier(row.key);
    assertUnique(preferenceKeys, key);
    try {
      if (parsePreference(key, row.value) !== row.value) fail();
    } catch {
      fail();
    }
  }
}

export function parseBackup(textValue: string): BackupTables {
  const value = object(JSON.parse(textValue.replace(/^\uFEFF/, '')));
  if (value.format !== 'quadra-local-archive' || typeof value.version !== 'number' ||
      !Number.isInteger(value.version) || value.version < 1 || value.version > 25) {
    throw new Error('Unsupported backup version');
  }
  const tables = readBackupTables(value.tables, value.version);
  validateRows(tables);
  return tables;
}

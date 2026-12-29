import { postingFingerprint } from '../import-one-money/overlap.ts';
import { validateScenario } from '../../domain/ledger/scenarios.ts';
import { cardKey, isDuplicatePayment, parseWalletCards } from '../../domain/ledger/wallet.ts';
import type { ForecastScenario } from '../../domain/ledger/scenarios.ts';
import type { BrokerCsvParse, BrokerImportPlan, PriceSource, SecurityHolding } from '../../domain/ledger/securities.ts';
import {
  importedMovementId, importedSecurityId, normalizeIsin, planBrokerImport, priceMicrosToMinor, priceMinorToMicros, SecurityInputError,
} from '../../domain/ledger/securities.ts';
import type { Space, SpaceMember } from '../../domain/ledger/spaces.ts';
import { assertCategoryParts, movementCategoryIds, replaceCategory, withCategoryParts } from '../../domain/ledger/category-parts.ts';
import { calculateBalances, getMovementPostings } from '../../domain/ledger/ledger.ts';
import type { LedgerAccount, Movement } from '../../domain/ledger/ledger.ts';
import { parseAccountingDate } from '../../domain/ledger/accounting-date.ts';
import type { AccountingDate } from '../../domain/ledger/accounting-date.ts';
import { parseMaturity, parseValuation } from '../../domain/ledger/investments.ts';
import type { AccountValuation } from '../../domain/ledger/investments.ts';
import { currencyDecimals, moneyFromMinorUnits, parseCurrencyCode } from '../../domain/ledger/money.ts';
import type { CurrencyCode, Money } from '../../domain/ledger/money.ts';
import { budgetsForMonth, parseMonth, parseReferenceQuote } from '../../domain/ledger/planning.ts';
import type { Budget, ReferenceQuote, SavingsAllocation, SavingsGoal } from '../../domain/ledger/planning.ts';
import { normalizeTag } from '../quick-add/note-tags.ts';
import { movementTags, renameTagText, tagKey, validTagName } from '../insights/tags.ts';
import { merchantKey } from '../../domain/ledger/merchant-rule.ts';
import type { MerchantRule } from '../../domain/ledger/merchant-rule.ts';
import { matchesExpense, validateDraft } from '../../domain/ledger/payment-draft.ts';
import type { DraftCapture, DraftDetails, PaymentDraft } from '../../domain/ledger/payment-draft.ts';
import { assertReimbursements, parseReimbursementTreatment } from '../../domain/ledger/reimbursements.ts';
import type { Person, ReimbursementAllocation, Reimbursements, ReimbursementShare, ReimbursementTreatment } from '../../domain/ledger/reimbursements.ts';
import type { CsvMapping } from '../import-one-money/column-mapping.ts';
import { previewOneMoneyImport } from '../import-one-money/preview.ts';
import type { ImportAccountChoices, OneMoneyPreview } from '../import-one-money/preview.ts';
import { backupColumns, backupTables, parseBackup, serializeBackup } from './backup.ts';
import { isPreferenceKey, parseInterestCategories, parsePreference } from '../../domain/ledger/preferences.ts';
import type { PreferenceKey, Preferences } from '../../domain/ledger/preferences.ts';
import { canLinkOccurrence, validateOccurrenceException, validateRecurrence } from '../../domain/ledger/forecast.ts';
import type { OccurrenceException, Recurrence } from '../../domain/ledger/forecast.ts';
import type { BackupRow, BackupTables } from './backup.ts';
import type { SyncCheckpoint, SyncLocalSnapshot } from '../sync/checkpoint.ts';
import { detachAccounts } from '../sync/space-detach.ts';
import type { SpaceLink, SpaceLinkState } from '../sync/space-link.ts';
import { migrations } from './schema.ts';
import { canonicalCategoryColor, nextCategoryColor } from '../categories/palette.ts';

type SqlValue = string | number | null;
export interface LedgerDatabase {
  readonly archiveRevision?: number;
  runConsistently?<T>(work: () => Promise<T>): Promise<T>;
  execAsync(sql: string): Promise<void>;
  getAllAsync<T>(sql: string, ...params: SqlValue[]): Promise<T[]>;
  runAsync(sql: string, ...params: SqlValue[]): Promise<unknown>;
}

type AccountRow = Omit<LedgerAccount, 'archived' | 'openedOn'> & { archived: number; openedOn: LedgerAccount['openedOn'] | null };
type CategoryRow = { id: string; name: string; type: 'expense' | 'income'; icon: string | null; color: string | null; archived: number; sort_order: number };
type Preview = Extract<OneMoneyPreview, { status: 'preview' }>;
type ReadyRow = Extract<Preview['rows'][number], { status: 'ready' }>;
export type ImportFile = { id: string; name: string; text: string; mapping?: CsvMapping; choices?: ImportAccountChoices };
type Match = { filename: string; line: number; fingerprint: string };
type ImportCandidate = { line: number; date: string; accountName: string; amount: Money; matches: readonly Match[] };
export type ImportOutcome = { written: number; skipped: number; invalid: number; review: number };
type ImportState = 'recorded' | 'review' | 'invalid' | 'undone';
type StoredSource = { line: number; state: ImportState; fingerprint: string | null; movement_id: string | null };
type DraftRow = {
  id: string; source: PaymentDraft['source']; external_id: string; original: string; details: string;
  created_at: string; status: PaymentDraft['status']; movement_id: string | null;
};
type StoredMovement = { payload: string; tag: string; revision: number };
type UndoRow = { id: string; payload: string; revision: number; linked: number; line: number };
export type ManualMovement = Extract<Movement, { type: 'expense' | 'income' | 'transfer' }>;
export type ReimbursementRequest = {
  payment: { id: string; date: AccountingDate; accountId: string; amount: Money; note: string } | { id: string };
  portions: readonly { shareId: string; minorUnits: number }[];
};
export type AccountChange = { account: LedgerAccount; amount: Money };
export type BalanceCheck = {
  id: string;
  account: LedgerAccount;
  date: AccountingDate;
  kind: 'opening' | 'adjustment';
  reported: Money;
  book: Money;
  difference: Money;
};
export type UndoPreview = {
  batchId: string;
  token: string;
  removable: number;
  protected: number;
  protectedRows: { line: number; edited: boolean; linked: boolean }[];
  changes: AccountChange[];
};

const selectAccounts = `SELECT id, name, currency, type, archived, opened_on AS openedOn, kind, description, icon, color, favorite, include_in_total AS includeInTotal, sort_order AS sortOrder, matures_on AS maturesOn, maturity_minor AS maturityMinor, space_id AS spaceId FROM accounts ORDER BY sort_order IS NULL, sort_order, name, id`;

/**
 * The security link and the creator live in their own columns, never in the JSON: an older payload that still carries
 * them (P8-04 before the fix) is ignored, so the column is the only source of truth.
 */
function readMovement({ payload }: Pick<StoredMovement, 'payload'>): Movement {
  const { securityId: _security, createdBy: _creator, ...movement } = JSON.parse(payload) as Movement & { createdBy?: unknown };
  return movement as Movement;
}

/** JSON stored for a movement: without the fields that have their own column (see readMovement). */
function storedPayload(movement: Movement) {
  const { securityId: _security, createdBy: _creator, ...rest } = movement as Movement & { createdBy?: unknown };
  return JSON.stringify(rest);
}

type SecurityRow = {
  id: string; account_id: string; isin: string; name: string; ticker: string | null; currency: CurrencyCode;
  quantity_micros: number; last_price_minor: number | null; last_price_micros: number | null; last_price_date: AccountingDate | null;
  price_source: Exclude<PriceSource, 'broker'> | null; price_origin: 'broker' | null; archived: number;
};

function readSecurity(row: SecurityRow): SecurityHolding {
  return {
    id: row.id, accountId: row.account_id, isin: row.isin, name: row.name, ticker: row.ticker, currency: row.currency,
    quantityMicros: row.quantity_micros,
    // Prices saved before six decimals existed only have minor units.
    lastPriceMicros: row.last_price_micros ?? (row.last_price_minor === null ? null : priceMinorToMicros(row.last_price_minor, row.currency)),
    lastPriceDate: row.last_price_date, priceSource: row.price_origin === 'broker' ? 'broker' : row.price_source, archived: row.archived === 1,
  };
}

const selectSecurities = 'SELECT id, account_id, isin, name, ticker, currency, quantity_micros, last_price_minor, last_price_micros, last_price_date, price_source, price_origin, archived FROM securities';

/** Type, day, accounts and amounts of a movement: what a balance check recorded against it depends on. */
function bookedFigures(movement: Movement) {
  const amounts = movement.type === 'transfer' ? [movement.fromAmount, movement.toAmount] : [movement.amount];
  return JSON.stringify([movement.type, movement.date, movementAccounts(movement), amounts.map(money => [money.currency, money.minorUnits])]);
}

function movementAccounts(movement: Movement): [string, string | null] {
  return movement.type === 'transfer' ? [movement.fromAccountId, movement.toAccountId] : [movement.accountId, null];
}

function categoryId(movement: Movement): string | null {
  return 'categoryId' in movement ? movement.categoryId ?? null : null;
}

function remapMovement(movement: Movement, id: string, accountId: (id: string) => string): Movement {
  return movement.type === 'transfer'
    ? { ...movement, id, fromAccountId: accountId(movement.fromAccountId), toAccountId: accountId(movement.toAccountId) }
    : { ...movement, id, accountId: accountId(movement.accountId) };
}

function fingerprint(row: ReadyRow) {
  const source = row.source;
  return JSON.stringify([
    source.date, source.type, source.accountName.normalize('NFC'), source.amount.currency, source.amount.minorUnits,
    source.type === 'transfer' ? source.destinationName.normalize('NFC') : null,
    source.secondaryAmount?.currency ?? null, source.secondaryAmount?.minorUnits ?? null,
  ]);
}

function toCandidate(row: ReadyRow, matches: readonly Match[]): ImportCandidate {
  const { line, date, accountName, amount } = row.source;
  return { line, date, accountName, amount, matches };
}

export class LedgerArchive {
  private queue: Promise<unknown> = Promise.resolve();
  private cachedSnapshot?: { revision: number | string; snapshot: Awaited<ReturnType<LedgerArchive['readSnapshot']>> };
  private readonly db: LedgerDatabase;
  private readonly createId: () => string;
  private readonly commitListeners = new Set<() => void>();

  /** Called after every saved change (P7-05: the alerts are worked out again). Returns the unsubscribe function. */
  onCommit(listener: () => void) {
    this.commitListeners.add(listener);
    return () => { this.commitListeners.delete(listener); };
  }

  constructor(db: LedgerDatabase, createId: () => string) {
    this.db = db;
    this.createId = createId;
  }

  private serial<T>(work: () => Promise<T>) {
    const result = this.queue.then(() => this.db.runConsistently ? this.db.runConsistently(work) : work());
    this.queue = result.catch(() => {});
    return result;
  }

  private atomic<T>(work: () => Promise<T>) {
    // This archive owns the connection. Serializing reads and writes keeps unrelated
    // queries out of an open transaction, while retaining foreign key enforcement.
    return this.serial(async () => {
      await this.db.execAsync('BEGIN IMMEDIATE');
      try {
        const result = await work();
        await this.db.execAsync('COMMIT');
        for (const listener of this.commitListeners) {
          try { listener(); } catch { /* An observer cannot undo a saved change. */ }
        }
        return result;
      } catch (error) {
        await this.db.execAsync('ROLLBACK');
        throw error;
      }
    });
  }

  async initialize() {
    await this.serial(() => this.db.execAsync('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;'));
    await this.atomic(async () => {
      const [schema] = await this.db.getAllAsync<{ user_version: number }>('PRAGMA user_version');
      if (schema.user_version > migrations.length) {
        throw new Error('Unsupported ledger archive version');
      }
      for (let index = schema.user_version; index < migrations.length; index++) {
        await this.db.execAsync(migrations[index]);
        await this.db.execAsync(`PRAGMA user_version = ${index + 1}`);
      }
    });
  }

  private async accounts(): Promise<LedgerAccount[]> {
    const rows = await this.db.getAllAsync<AccountRow>(selectAccounts);
    return rows.map(({ archived, openedOn, ...row }) => ({ ...row, archived: Boolean(archived), openedOn: openedOn ?? undefined }));
  }

  private async movements() {
    const rows = await this.db.getAllAsync<StoredMovement & { created_by: string | null; security_id: string | null }>(
      'SELECT payload, tag, revision, created_by, security_id FROM movements ORDER BY rowid DESC',
    );
    return rows.map(row => {
      const parsed = readMovement(row);
      const movement = {
        ...parsed,
        ...(row.created_by ? { createdBy: row.created_by } : {}),
        ...(row.security_id ? { securityId: row.security_id } : {}),
      };
      return { movement, tag: row.tag, revision: row.revision };
    });
  }

  private async archiveGeneration() {
    const [row] = await this.db.getAllAsync<{ value: number }>('SELECT value FROM archive_generation WHERE id = 1');
    return row.value;
  }

  private async assertArchiveGeneration(expected: number) {
    if (await this.archiveGeneration() !== expected) throw new Error('Archive changed since the movement was opened');
  }

  /**
   * Revision of a SQLite file without its own counter (iPhone): `data_version` changes when another connection writes
   * (Wallet, App Intents), `total_changes()` when this one does. Equal values mean nothing changed since the last read,
   * so the snapshot is reused instead of reading and recalculating the whole archive on every screen.
   */
  private async connectionRevision() {
    try {
      const [version] = await this.db.getAllAsync<{ data_version: number }>('PRAGMA data_version');
      const [changes] = await this.db.getAllAsync<{ changes: number }>('SELECT total_changes() AS changes');
      if (version?.data_version === undefined || changes?.changes === undefined) return undefined;
      return `${version.data_version}:${changes.changes}`;
    } catch {
      return undefined;
    }
  }

  snapshot() {
    return this.serial(async () => {
      const revision = this.db.archiveRevision ?? await this.connectionRevision();
      if (revision !== undefined && this.cachedSnapshot?.revision === revision) return this.cachedSnapshot.snapshot;
      const snapshot = await this.readSnapshot();
      if (revision !== undefined) this.cachedSnapshot = { revision, snapshot };
      return snapshot;
    });
  }

  private async readSnapshot() {
    const accounts = await this.accounts();
    const entries = await this.movements();
    const batches = await this.db.getAllAsync<{ id: string; filename: string; created_at: string }>(
      'SELECT id, filename, created_at FROM import_batches ORDER BY created_at DESC, id',
    );
    const categories = (await this.db.getAllAsync<CategoryRow>('SELECT * FROM categories ORDER BY sort_order, name, id'))
      .map(({ archived, ...category }) => ({ ...category, archived: archived === 1 }));
    const balances = calculateBalances(accounts, entries.map(({ movement }) => movement));
    const previous = await this.db.getAllAsync('SELECT 1 FROM restore_history WHERE id = 1');
    const reimbursements = await this.readReimbursements();
    const personalLoans = await this.db.getAllAsync<{ account_id: string; person_id: string }>('SELECT * FROM personal_loans');
    const preferences = await this.readPreferences();
    const valuations = await this.db.getAllAsync<AccountValuation>('SELECT account_id, date, value_minor FROM account_valuations ORDER BY account_id, date');
    const budgets = await this.db.getAllAsync<Budget>('SELECT * FROM budgets ORDER BY month DESC, currency, id');
    const spaces = (await this.db.getAllAsync<{ id: string; name: string; kind: 'personal' | 'shared'; created_at: string; archived: number }>(
      'SELECT id, name, kind, created_at, archived FROM spaces ORDER BY name, id',
    )).map(row => ({ id: row.id, name: row.name, kind: row.kind, createdAt: row.created_at, archived: row.archived === 1 } satisfies Space));
    const spaceMembers = (await this.db.getAllAsync<{ space_id: string; member_id: string; label: string; role: 'owner' | 'editor' | 'viewer'; status: 'active' | 'invited' | 'revoked'; created_at: string }>(
      'SELECT space_id, member_id, label, role, status, created_at FROM space_members ORDER BY label, member_id',
    )).map(row => ({ spaceId: row.space_id, memberId: row.member_id, label: row.label, role: row.role, status: row.status, createdAt: row.created_at } satisfies SpaceMember));
    const securities = (await this.db.getAllAsync<SecurityRow>(`${selectSecurities} ORDER BY name, isin`)).map(readSecurity);
    const brokerImports = await this.readBrokerImports();
    // P8-01: which member this device is in each space, without the credential and keys.
    const spaceIdentities = (await this.readSpaceLinks()).map(link => ({
      spaceId: link.spaceId, memberId: link.memberId, linked: !!(link.origin && link.token && link.memberKey),
      revision: link.state.revision, problem: link.state.problem ?? null, syncedAt: link.state.syncedAt ?? null,
      pending: !!link.state.attempt, conflict: link.state.conflict?.rows ?? null, lastError: link.state.lastError ?? null, anchored: link.state.anchored ?? null,
      awaiting: link.state.awaiting === true, rotationRequired: link.state.rotationRequired ?? null, rotationPending: link.state.rotationPending === true,
    }));
    return { preferences, budgets, valuations, spaces, spaceMembers, spaceIdentities, securities, brokerImports, generation: await this.archiveGeneration(), accounts, entries, batches, categories, balances, reimbursements, personalLoans, hasPreviousBackup: previous.length > 0,
      manualRates: await this.db.getAllAsync<{ account_id: string; date: string; currency: string; units_per_eur: string }>(
        "SELECT account_id,date,currency,units_per_eur FROM reference_rates WHERE source='manual'"),
      quotes: await this.readReferenceQuotes(), ...await this.readCalendar(), scenarios: await this.readScenarios() };
  }

  /** P8-01: creates or updates a shared space. */
  saveSpace(space: { id: string; name: string; kind?: 'personal' | 'shared'; createdAt?: string; archived?: boolean }) {
    return this.atomic(async () => {
      const name = space.name.trim();
      if (!name) throw new Error('Space name is required');
      const createdAt = space.createdAt ?? new Date().toISOString();
      await this.db.runAsync(
        `INSERT INTO spaces (id, name, kind, created_at, archived) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, archived = excluded.archived`,
        space.id, name, space.kind ?? 'shared', createdAt, space.archived ? 1 : 0,
      );
    });
  }

  /** P8-01: adds or updates a member's role and status inside a shared space. */
  saveSpaceMember(member: { spaceId: string; memberId: string; label: string; role: 'owner' | 'editor' | 'viewer'; status: 'active' | 'invited' | 'revoked'; createdAt?: string }) {
    return this.atomic(async () => {
      const label = member.label.trim();
      if (!label) throw new Error('Member label is required');
      await this.db.runAsync(
        `INSERT INTO space_members (space_id, member_id, label, role, status, created_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(space_id, member_id) DO UPDATE SET label = excluded.label, role = excluded.role, status = excluded.status`,
        member.spaceId, member.memberId, label, member.role, member.status, member.createdAt ?? new Date().toISOString(),
      );
    });
  }

  /**
   * P8-01: moves an account into a shared space or back to personal (null). When an account leaves a space, it becomes
   * a detached private account with a new deterministic id (and new ids for its movements and holdings) so it can never
   * collide with the shared copy later. When entering a space, movements without an author record this device's member.
   * Returns the resulting account id (new id when detached, original id otherwise).
   */
  assignAccountSpace(accountId: string, spaceId: string | null): Promise<string> {
    return this.atomic(async () => {
      const [existing] = await this.db.getAllAsync<{ id: string; space_id: string | null }>('SELECT id, space_id FROM accounts WHERE id = ?', accountId);
      if (!existing) throw new Error('Account is no longer available');
      if (spaceId !== null) {
        const [space] = await this.db.getAllAsync('SELECT 1 FROM spaces WHERE id = ?', spaceId);
        if (!space) throw new Error('Space is no longer available');
      }
      if (existing.space_id === spaceId) return accountId;
      let targetId = accountId;
      if (existing.space_id !== null) {
        const tables = parseBackup(await this.buildBackup());
        const link = (await this.readSpaceLinks()).find(item => item.spaceId === existing.space_id);
        const sharedIds = new Set(tables.accounts
          .filter(row => row.space_id === existing.space_id && String(row.id) !== accountId)
          .map(row => String(row.id)));
        const detached = detachAccounts(tables, [accountId], {
          spaceId: existing.space_id, memberId: link?.memberId ?? 'local', sharedIds, mode: 'detach', keepCrossTransfers: true,
        });
        for (const [oldId, newId] of detached.movements) {
          await this.db.runAsync(
            "UPDATE local_receipt_photos SET owner_id = ? WHERE owner_type = 'movement' AND owner_id = ?",
            newId, oldId,
          );
        }
        await this.replaceBackupTables(detached.tables, true);
        targetId = detached.accounts.get(accountId) ?? accountId;
      }
      if (spaceId !== null) {
        await this.db.runAsync('UPDATE accounts SET space_id = ? WHERE id = ?', spaceId, targetId);
        await this.db.runAsync(
          `UPDATE movements SET created_by = (SELECT member_id FROM space_links WHERE space_id = ?)
           WHERE created_by IS NULL AND (account_id = ? OR other_account_id = ?)`,
          spaceId, targetId, targetId,
        );
      }
      return targetId;
    });
  }

  private async readSpaceLinks(): Promise<SpaceLink[]> {
    const rows = await this.db.getAllAsync<{ space_id: string; member_id: string; origin: string | null; token: string | null; member_key: string | null; state: string }>(
      "SELECT space_id, member_id, origin, token, member_key, state FROM space_links WHERE space_id NOT LIKE 'pending-claim:%' ORDER BY space_id",
    );
    return rows.map(row => ({
      spaceId: row.space_id, memberId: row.member_id, origin: row.origin, token: row.token, memberKey: row.member_key,
      state: { revision: 0, base: null, attempt: null, ...JSON.parse(row.state) as Partial<SpaceLinkState> },
    }));
  }

  /** P8-01: every shared space adopts its server copy at the next sync (the local archive was replaced). */
  private async resetSpaceBases() {
    for (const link of await this.readSpaceLinks()) {
      await this.writeSpaceLink({ ...link, state: { ...link.state, base: null, attempt: null, conflict: null } });
    }
  }

  /** P8-01: records the outcome of a background sync of a space (an error to show, or none). */
  patchSpaceLinkState(spaceId: string, patch: Partial<SpaceLinkState>) {
    return this.atomic(async () => {
      const link = (await this.readSpaceLinks()).find(item => item.spaceId === spaceId);
      if (link) await this.writeSpaceLink({ ...link, state: { ...link.state, ...patch } });
    });
  }

  /** P8-01: this device's links to shared spaces, with their secrets. Only the space sync reads them. */
  spaceLinks() {
    return this.serial(() => this.readSpaceLinks());
  }

  private async writeSpaceLink(link: SpaceLink) {
    await this.db.runAsync(
      `INSERT INTO space_links (space_id, member_id, origin, token, member_key, state) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(space_id) DO UPDATE SET member_id = excluded.member_id, origin = excluded.origin, token = excluded.token,
       member_key = excluded.member_key, state = excluded.state`,
      link.spaceId, link.memberId, link.origin, link.token, link.memberKey, JSON.stringify(link.state),
    );
  }

  /** P8-01: saves this device's link to a space (after creating it or accepting an invitation). */
  saveSpaceLink(link: SpaceLink) {
    return this.atomic(() => this.writeSpaceLink(link));
  }

  /** P8-01: forgets this device's link to a space. The rows of the space stay in the archive. */
  removeSpaceLink(spaceId: string) {
    return this.atomic(async () => { await this.db.runAsync('DELETE FROM space_links WHERE space_id = ?', spaceId); });
  }

  /** P8-01: creates a shared space already registered on the server, its owner and this device's link, together. */
  createLinkedSpace(input: { space: { id: string; name: string; createdAt: string }; owner: { label: string }; link: SpaceLink }) {
    return this.atomic(async () => {
      const name = input.space.name.trim();
      const label = input.owner.label.trim();
      if (!name || !label || input.link.spaceId !== input.space.id) throw new Error('Space details are required');
      const now = input.space.createdAt;
      await this.db.runAsync('INSERT INTO spaces (id, name, kind, created_at, archived) VALUES (?, ?, ?, ?, 0)',
        input.space.id, name, 'shared', now);
      await this.db.runAsync(
        'INSERT INTO space_members (space_id, member_id, label, role, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
        input.space.id, input.link.memberId, label, 'owner', 'active', now,
      );
      await this.writeSpaceLink(input.link);
    });
  }

  /** P8-01: the local archive and the link of one space, read together for the space sync. */
  spaceSyncSnapshot(spaceId: string) {
    return this.serial(async () => {
      const link = (await this.readSpaceLinks()).find(item => item.spaceId === spaceId);
      if (!link) throw new Error('This device is not linked to the space');
      return { backup: await this.buildBackup(), link };
    });
  }

  /**
   * P8-01: stores the result of a space sync only if neither the archive nor the link changed since `expected` was read
   * (the same optimistic check as the personal sync). It never touches the personal sync checkpoint.
   */
  applySpaceSync(expected: { backup: string; link: SpaceLink }, state: SpaceLinkState, backup = expected.backup, memberKey = expected.link.memberKey) {
    return this.atomic(async () => {
      const current = (await this.readSpaceLinks()).find(item => item.spaceId === expected.link.spaceId);
      if (!current || JSON.stringify(current) !== JSON.stringify(expected.link) || await this.buildBackup() !== expected.backup) return false;
      if (backup !== expected.backup) await this.replaceBackupTables(parseBackup(backup), true);
      await this.writeSpaceLink({ ...current, memberKey, state });
      return true;
    });
  }

  /**
   * P8-01: an invitation being claimed: the credential and the new key pair are stored before the claim is sent, so a
   * crash between the claim and the link does not lose the invitation. Kept apart from the real links.
   */
  pendingSpaceClaim(claim: string) {
    return this.serial(async () => {
      const [row] = await this.db.getAllAsync<{ token: string; member_key: string; state: string }>(
        'SELECT token, member_key, state FROM space_links WHERE space_id = ?', `pending-claim:${claim}`,
      );
      return row ? { token: row.token, memberKey: row.member_key, ...JSON.parse(row.state) as { origin: string; inviteAuth: string; publicKey: string; proof: string; signingKey: string; signingPrivateKey: string } } : null;
    });
  }

  savePendingSpaceClaim(claim: string, value: { token: string; memberKey: string; origin: string; inviteAuth: string; publicKey: string; proof: string; signingKey: string; signingPrivateKey: string }) {
    return this.atomic(async () => {
      const { token, memberKey, ...state } = value;
      await this.db.runAsync(
        `INSERT INTO space_links (space_id, member_id, origin, token, member_key, state) VALUES (?, '', ?, ?, ?, ?)
         ON CONFLICT(space_id) DO NOTHING`,
        `pending-claim:${claim}`, value.origin, token, memberKey, JSON.stringify(state),
      );
    });
  }

  /** P8-01: an invitation that can no longer be used: its pending claim (with private keys) is deleted. */
  removePendingSpaceClaim(claim: string) {
    return this.atomic(async () => { await this.db.runAsync('DELETE FROM space_links WHERE space_id = ?', `pending-claim:${claim}`); });
  }

  /** P8-01: the claimed invitation becomes a real link in one step. */
  completeSpaceClaim(claim: string, link: SpaceLink) {
    return this.atomic(async () => {
      if ((await this.readSpaceLinks()).some(item => item.spaceId === link.spaceId)) throw new Error('This device is already in this space');
      await this.writeSpaceLink(link);
      await this.db.runAsync('DELETE FROM space_links WHERE space_id = ?', `pending-claim:${claim}`);
    });
  }

  /** P8-01: records which member entered a movement. */
  setMovementCreator(movementId: string, memberId: string | null) {
    return this.atomic(async () => {
      await this.db.runAsync('UPDATE movements SET created_by = ? WHERE id = ?', memberId, movementId);
    });
  }

  /** P8-04: creates or updates a security holding inside an investment account. */
  saveSecurity(holding: {
    id: string; accountId: string; isin: string; name: string; ticker?: string | null; currency: CurrencyCode;
    quantityMicros: number; lastPriceMicros?: number | null; lastPriceDate?: AccountingDate | null; priceSource?: PriceSource | null; archived?: boolean;
  }) {
    return this.atomic(() => this.writeSecurity(holding));
  }

  private async writeSecurity(holding: Parameters<LedgerArchive['saveSecurity']>[0]) {
    const isin = normalizeIsin(holding.isin);
    const name = holding.name.trim();
    if (!name) throw new SecurityInputError('name');
    if (!Number.isSafeInteger(holding.quantityMicros) || holding.quantityMicros < 0) throw new SecurityInputError('quantity');
    const price = holding.lastPriceMicros ?? null;
    if (price !== null && (!Number.isSafeInteger(price) || price < 0)) throw new SecurityInputError('price');
    const currency = parseCurrencyCode(holding.currency);
    const [account] = await this.db.getAllAsync<{ currency: string; kind: string | null }>('SELECT currency, kind FROM accounts WHERE id = ?', holding.accountId);
    if (!account || account.kind !== 'investment') throw new Error('Unknown investment account');
    if (account.currency !== currency) throw new Error('Security currency differs from the account');
    // One holding per ISIN in an account: a second one would split quantities and confuse imports.
    const [twin] = await this.db.getAllAsync('SELECT 1 FROM securities WHERE account_id = ? AND isin = ? AND id <> ?', holding.accountId, isin, holding.id);
    if (twin) throw new Error('Security already in account');
    const source = price === null ? null : holding.priceSource ?? 'manual';
    await this.db.runAsync(
      `INSERT INTO securities (id, account_id, isin, name, ticker, currency, quantity_micros, last_price_minor, last_price_micros, last_price_date, price_source, price_origin, archived)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, ticker = excluded.ticker, quantity_micros = excluded.quantity_micros,
         last_price_minor = excluded.last_price_minor, last_price_micros = excluded.last_price_micros, last_price_date = excluded.last_price_date,
         price_source = excluded.price_source, price_origin = excluded.price_origin, archived = excluded.archived`,
      holding.id, holding.accountId, isin, name, holding.ticker?.trim() || null, currency, holding.quantityMicros,
      price === null ? null : priceMicrosToMinor(price, currency), price, price === null ? null : holding.lastPriceDate ?? null,
      source === null ? null : source === 'broker' ? 'manual' : source, source === 'broker' ? 'broker' : null, holding.archived ? 1 : 0,
    );
  }

  /** P8-04: updates the last price and date of a security (manual or on-demand free provider). */
  updateSecurityPrice(id: string, priceMicros: number, date: AccountingDate, source: Exclude<PriceSource, 'broker'>, ticker?: string | null) {
    return this.atomic(async () => {
      if (!Number.isSafeInteger(priceMicros) || priceMicros < 0) throw new SecurityInputError('price');
      parseAccountingDate(date);
      const [row] = await this.db.getAllAsync<{ currency: CurrencyCode }>('SELECT currency FROM securities WHERE id = ?', id);
      if (!row) throw new Error('Unknown security');
      await this.db.runAsync(
        `UPDATE securities SET last_price_minor = ?, last_price_micros = ?, last_price_date = ?, price_source = ?, price_origin = NULL,
           ticker = COALESCE(?, ticker) WHERE id = ?`,
        priceMicrosToMinor(priceMicros, row.currency), priceMicros, date, source, ticker ?? null, id,
      );
    });
  }

  /** P8-04: symbol used by the online price source ("SWDA:XMIL" for Twelve Data, "SWDA.LSE" for EODHD); empty clears it. */
  updateSecurityTicker(id: string, ticker: string) {
    return this.atomic(async () => {
      await this.db.runAsync('UPDATE securities SET ticker = ? WHERE id = ?', ticker.trim().toUpperCase() || null, id);
    });
  }

  /**
   * P8-04: removes a security. Its dividends stay as ordinary income (no longer linked). The broker rows of its trades are
   * forgotten, so importing the same file again recreates the holding; the rows of its dividends and costs stay
   * remembered (their movements still exist), so they are never booked twice.
   */
  deleteSecurity(id: string) {
    return this.atomic(async () => {
      await this.db.runAsync('UPDATE movements SET security_id = NULL WHERE security_id = ?', id);
      await this.db.runAsync('DELETE FROM broker_imports WHERE security_id = ? AND movement_id IS NULL', id);
      await this.db.runAsync('UPDATE broker_imports SET security_id = NULL WHERE security_id = ?', id);
      await this.db.runAsync('DELETE FROM securities WHERE id = ?', id);
    });
  }

  /** P8-04: links a dividend/coupon income movement to a security so it sums into I7 Interessi. */
  setMovementSecurity(movementId: string, securityId: string | null) {
    return this.atomic(() => this.linkMovementSecurity(movementId, securityId));
  }

  private async linkMovementSecurity(movementId: string, securityId: string | null) {
    if (securityId !== null) {
      const [row] = await this.db.getAllAsync<{ account_id: string }>('SELECT account_id FROM securities WHERE id = ?', securityId);
      const [movement] = await this.db.getAllAsync<StoredMovement>('SELECT payload, tag, revision FROM movements WHERE id = ?', movementId);
      if (!row || !movement) throw new Error('Unknown security or movement');
      const parsed = readMovement(movement);
      if (parsed.type !== 'income' || parsed.accountId !== row.account_id) throw new Error('Only income of the same account can be a dividend');
    }
    await this.db.runAsync('UPDATE movements SET security_id = ? WHERE id = ?', securityId, movementId);
  }

  /** P8-04: books a dividend or coupon as income of the account, linked to the security, in one transaction. */
  recordDividend(input: { id: string; securityId: string; date: AccountingDate; amount: Money; note: string }) {
    return this.atomic(async () => {
      const [security] = await this.db.getAllAsync<SecurityRow>(`${selectSecurities} WHERE id = ?`, input.securityId);
      if (!security) throw new Error('Unknown security');
      if (input.amount.minorUnits <= 0 || input.amount.currency !== security.currency) throw new SecurityInputError('amount');
      const movement: Movement = { id: input.id, type: 'income', date: parseAccountingDate(input.date), accountId: security.account_id,
        amount: moneyFromMinorUnits(input.amount.minorUnits, security.currency), note: input.note };
      getMovementPostings(movement, new Map((await this.accounts()).map(account => [account.id, account])));
      await this.insertMovement(movement, '');
      await this.linkMovementSecurity(movement.id, security.id);
      await this.assertBalances();
    });
  }

  /** Broker rows already applied whose dividend (if any) still exists: a deleted dividend can be imported again. */
  private async readBrokerImports() {
    return this.db.getAllAsync<{ fingerprint: string; account_id: string; security_id: string | null; movement_id: string | null }>(
      `SELECT fingerprint, account_id, security_id, movement_id FROM broker_imports
       WHERE movement_id IS NULL OR movement_id IN (SELECT id FROM movements) ORDER BY fingerprint`,
    );
  }

  private async brokerPlan(accountId: string, parsed: Pick<BrokerCsvParse, 'rows' | 'errors'>) {
    const [account] = await this.db.getAllAsync<{ currency: CurrencyCode; kind: string | null }>('SELECT currency, kind FROM accounts WHERE id = ?', accountId);
    if (!account || account.kind !== 'investment') throw new Error('Unknown investment account');
    const holdings = (await this.db.getAllAsync<SecurityRow>(`${selectSecurities} WHERE account_id = ?`, accountId)).map(readSecurity);
    const imported = new Set((await this.readBrokerImports()).filter(row => row.account_id === accountId).map(row => row.fingerprint));
    return { holdings, plan: planBrokerImport({ accountId, accountCurrency: account.currency, holdings, imported, parsed }) };
  }

  /** P8-04: what importing the broker rows into the account would do, without changing anything. */
  previewBrokerImport(accountId: string, parsed: Pick<BrokerCsvParse, 'rows' | 'errors'>): Promise<BrokerImportPlan> {
    return this.serial(async () => (await this.brokerPlan(accountId, parsed)).plan);
  }

  /**
   * P8-04: applies a broker CSV to an investment account, all or nothing. Any error in the plan (unreadable row, other
   * currency, selling more than held) refuses the whole file; rows already imported are skipped, so importing the same
   * file twice changes nothing the second time. Ids come from the account, the ISIN and the row: two devices importing
   * the same file before syncing write identical rows.
   */
  importBrokerRows(accountId: string, parsed: Pick<BrokerCsvParse, 'rows' | 'errors'>, options: {
    dividendNote: (name: string, isin: string, taxMinor: number) => string;
    costNote: (kind: 'tax' | 'fee', name: string) => string;
    costCategory: (kind: 'tax' | 'fee') => string;
  }) {
    return this.atomic(async () => {
      const { holdings, plan } = await this.brokerPlan(accountId, parsed);
      if (plan.errors.length) throw new Error('Broker file has errors');
      const byIsin = new Map(holdings.map(holding => [holding.isin, holding]));
      const movementOf = new Map<number, string>();
      let applied = 0;
      const record = (fingerprint: string, securityId: string | null, movementId: string | null) => this.db.runAsync(
        `INSERT INTO broker_imports (fingerprint, account_id, security_id, movement_id) VALUES (?, ?, ?, ?)
         ON CONFLICT(fingerprint) DO UPDATE SET security_id = excluded.security_id, movement_id = excluded.movement_id`,
        fingerprint, accountId, securityId, movementId,
      );
      // Dividends before the withholdings netted into them, so their movement exists.
      const ordered = [...plan.items].sort((a, b) => Number(a.nettedInto !== undefined) - Number(b.nettedInto !== undefined));
      for (const { row, fingerprint, duplicate, taxMinor, nettedInto } of ordered) {
        if (duplicate) continue;
        applied++;
        let holding = row.isin ? byIsin.get(row.isin) : undefined;
        if (row.action === 'tax' || row.action === 'fee') {
          if (nettedInto !== undefined) {
            await record(fingerprint, holding?.id ?? null, movementOf.get(nettedInto) ?? null);
            continue;
          }
          const movementId = importedMovementId(fingerprint);
          const categoryId = await this.ensureCategory(options.costCategory(row.action), 'expense');
          await this.insertMovement({ id: movementId, type: 'expense', date: row.date, accountId, categoryId,
            amount: moneyFromMinorUnits(row.amountMinor, row.currency), note: options.costNote(row.action, holding?.name ?? row.name) }, '');
          await record(fingerprint, holding?.id ?? null, movementId);
          continue;
        }
        const isin = row.isin!;
        if (!holding) {
          holding = {
            id: importedSecurityId(accountId, isin), accountId, isin, name: row.name, ticker: null, currency: row.currency,
            quantityMicros: 0, lastPriceMicros: null, lastPriceDate: null, priceSource: null, archived: false,
          };
        }
        const quantity = row.action === 'buy' ? holding.quantityMicros + row.quantityMicros
          : row.action === 'sell' ? holding.quantityMicros - row.quantityMicros : holding.quantityMicros;
        // A trade price replaces the saved one only when it is newer, or of the same day and itself from a file: a price
        // written by hand or fetched online that day wins.
        const newerPrice = row.action !== 'dividend' && row.priceMicros !== null && (holding.lastPriceDate === null
          || row.date > holding.lastPriceDate || (row.date === holding.lastPriceDate && holding.priceSource === 'broker'));
        holding = {
          ...holding, quantityMicros: quantity, archived: false,
          ...(newerPrice ? { lastPriceMicros: row.priceMicros, lastPriceDate: row.date, priceSource: 'broker' as const } : {}),
        };
        await this.writeSecurity(holding);
        byIsin.set(isin, holding);
        let movementId: string | null = null;
        if (row.action === 'dividend') {
          movementId = importedMovementId(fingerprint);
          await this.insertMovement({ id: movementId, type: 'income', date: row.date, accountId,
            amount: moneyFromMinorUnits(row.amountMinor - (taxMinor ?? 0), row.currency),
            note: options.dividendNote(holding.name, holding.isin, taxMinor ?? 0) }, '');
          await this.db.runAsync('UPDATE movements SET security_id = ? WHERE id = ?', holding.id, movementId);
          movementOf.set(row.line, movementId);
        }
        await record(fingerprint, holding.id, movementId);
      }
      await this.assertBalances();
      return { applied, skipped: plan.duplicates };
    });
  }

  private async readScenarios(): Promise<ForecastScenario[]> {
    const rows = await this.db.getAllAsync<{ id: string; name: string; account_id: string; details: string }>(
      'SELECT id, name, account_id, details FROM forecast_scenarios ORDER BY name, id');
    return rows.map(row => {
      const details = JSON.parse(row.details) as Pick<ForecastScenario, 'items' | 'removed'>;
      return { id: row.id, name: row.name, accountId: row.account_id, items: details.items, removed: details.removed };
    });
  }

  /** P2-03: saves (or replaces) a forecast scenario. It never touches the ledger. */
  saveScenario(scenario: ForecastScenario) {
    return this.atomic(async () => {
      const accounts = new Map((await this.accounts()).filter(account => !account.archived).map(account => [account.id, account]));
      const clean = validateScenario({ ...scenario, removed: [...new Set(scenario.removed)] }, accounts);
      const details = JSON.stringify({ items: clean.items, removed: clean.removed });
      await this.db.runAsync(
        `INSERT INTO forecast_scenarios (id, name, account_id, details) VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, account_id = excluded.account_id, details = excluded.details`,
        clean.id, clean.name, clean.accountId, details,
      );
    });
  }

  deleteScenario(id: string) {
    return this.atomic(() => this.db.runAsync('DELETE FROM forecast_scenarios WHERE id = ?', id));
  }

  private async readCalendar() {
    const recurrences = await this.db.getAllAsync<Recurrence>('SELECT * FROM recurrences ORDER BY starts_on, id');
    const occurrenceExceptions = await this.db.getAllAsync<OccurrenceException>('SELECT * FROM occurrence_exceptions');
    return { recurrences, occurrenceExceptions };
  }

  calendar() {
    return this.serial(() => this.readCalendar());
  }

  saveRecurrence(rule: Recurrence) {
    return this.atomic(async () => {
      validateRecurrence(rule, (await this.accounts()).find(account => account.id === rule.account_id && !account.archived));
      const [current] = await this.db.getAllAsync<Recurrence>('SELECT * FROM recurrences WHERE id = ?', rule.id);
      if (current) {
        if (backupColumns.recurrences.some(column => current[column] !== (rule[column] ?? null))) throw new Error('Recurrence already exists');
        return;
      }
      await this.db.runAsync(
        `INSERT INTO recurrences (id, account_id, name, kind, frequency, starts_on, amount_minor, estimated, subscription_months, ends_before, recurrence_ends_before, cadence)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        rule.id, rule.account_id, rule.name, rule.kind, rule.frequency, rule.starts_on, rule.amount_minor, rule.estimated,
        rule.subscription_months ?? null, rule.ends_before ?? null, rule.recurrence_ends_before ?? null, rule.cadence ?? null,
      );
    });
  }

  updateSubscription(expected: Recurrence, changes: Partial<Pick<Recurrence, 'name' | 'amount_minor' | 'ends_before'>>) {
    return this.atomic(async () => {
      const [current] = await this.db.getAllAsync<Recurrence>('SELECT * FROM recurrences WHERE id = ?', expected.id);
      if (!current?.subscription_months ||
          backupColumns.recurrences.some(column => current[column] !== (expected[column] ?? null))) {
        throw new Error('Subscription has changed');
      }
      const updated = { ...current, ...changes };
      validateRecurrence(updated, (await this.accounts()).find(account => account.id === current.account_id));
      await this.db.runAsync(
        'UPDATE recurrences SET name = ?, amount_minor = ?, ends_before = ? WHERE id = ?',
        updated.name, updated.amount_minor, updated.ends_before ?? null, updated.id,
      );
    });
  }

  endRecurrence(expected: Recurrence, date: AccountingDate, generation: number) {
    return this.atomic(async () => {
      await this.assertArchiveGeneration(generation);
      parseAccountingDate(date);
      const [current] = await this.db.getAllAsync<Recurrence>('SELECT * FROM recurrences WHERE id = ?', expected.id);
      if (!current || current.subscription_months || current.frequency !== 'monthly' ||
          backupColumns.recurrences.some(column => current[column] !== (expected[column] ?? null))) {
        throw new Error('Recurrence has changed');
      }
      if (current.recurrence_ends_before) return;
      await this.db.runAsync('UPDATE recurrences SET recurrence_ends_before = ? WHERE id = ?', date, current.id);
    });
  }

  saveOccurrence(exception: OccurrenceException, expected?: OccurrenceException) {
    return this.atomic(async () => {
      const { recurrence_id, date, amount_minor, skipped, movement_id } = exception;
      const [rule] = await this.db.getAllAsync<Recurrence>('SELECT * FROM recurrences WHERE id = ?', recurrence_id);
      if (!rule) throw new Error('Recurrence no longer exists');
      const [stored] = movement_id === null ? [] : await this.db.getAllAsync<StoredMovement>(
        'SELECT payload, tag, revision FROM movements WHERE id = ?', movement_id,
      );
      validateOccurrenceException(exception, rule, stored && readMovement(stored));
      const [current] = await this.db.getAllAsync<OccurrenceException>(
        'SELECT * FROM occurrence_exceptions WHERE recurrence_id = ? AND date = ?', recurrence_id, date,
      );
      const same = (left: OccurrenceException, right?: OccurrenceException) =>
        backupColumns.occurrence_exceptions.every(column => left[column] === right?.[column]);
      if (same(exception, current)) return;
      if (current ? !same(current, expected) : expected !== undefined) throw new Error('Occurrence changed');
      if (rule.recurrence_ends_before && date >= rule.recurrence_ends_before && (!current?.movement_id || movement_id !== null)) {
        throw new Error('Recurrence has ended');
      }
      if (rule.ends_before && date >= rule.ends_before && (!current?.movement_id || movement_id !== null)) {
        throw new Error('Subscription has ended');
      }
      await this.db.runAsync(
        `INSERT INTO occurrence_exceptions (recurrence_id, date, amount_minor, skipped, movement_id) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(recurrence_id, date) DO UPDATE SET amount_minor = excluded.amount_minor,
           skipped = excluded.skipped, movement_id = excluded.movement_id`,
        recurrence_id, date, amount_minor, skipped, movement_id,
      );
    });
  }

  private async assess(file: ImportFile) {
    const accounts = await this.accounts();
    const preview = previewOneMoneyImport(file.text, accounts, file.mapping, file.choices);
    const existing = new Map((await this.db.getAllAsync<StoredSource>(
      'SELECT line, state, fingerprint, movement_id FROM import_rows WHERE batch_id = ?', file.id,
    )).map(row => [row.line, row]));
    const overlaps = new Map<string, Match[]>();
    const matches = await this.db.getAllAsync<Match>(
      `SELECT b.filename, r.line, r.fingerprint FROM import_rows r JOIN import_batches b ON b.id = r.batch_id
       WHERE r.fingerprint IS NOT NULL AND r.state = 'recorded' AND r.movement_id IS NOT NULL AND r.batch_id <> ?`,
      file.id,
    );
    for (const match of matches) {
      const key = postingFingerprint(match.fingerprint);
      const group = overlaps.get(key);
      if (group) group.push(match);
      else overlaps.set(key, [match]);
    }
    return { accounts, preview, existing, overlaps };
  }

  prepareImport(file: ImportFile) {
    return this.serial(async () => {
      const { accounts, preview, existing, overlaps } = await this.assess(file);
      const categoryRows = await this.db.getAllAsync<{ name: string; type: string }>('SELECT name, type FROM categories');
      const categoryKeys = new Set(categoryRows.map(({ name, type }) => JSON.stringify([type, name])));
      const displayPreview = preview.status === 'preview' ? {
        ...preview,
        categories: preview.categories.filter(category => !categoryKeys.has(category.id)),
      } : preview;
      const candidates = preview.status === 'preview'
        ? preview.rows.flatMap(row => {
          if (row.status !== 'ready') return [];
          const state = existing.get(row.source.line)?.state;
          const matches = overlaps.get(postingFingerprint(fingerprint(row)));
          return state !== 'recorded' && state !== 'undone' && matches ? [toCandidate(row, matches)] : [];
        })
        : [];
      const recorded = [...existing.values()].filter(row => row.state === 'recorded').length;
      const reviewRows = preview.status === 'preview' ? preview.rows
        .filter(row => row.status !== 'ready')
        .filter(row => existing.get(row.source.line)?.state !== 'recorded') : [];
      const accountIds = new Set(reviewRows.flatMap(row => row.status === 'review'
        ? row.ambiguousAccounts.flatMap(choice => choice.candidates.map(account => account.id)) : [],
      ));
      const accountBalances = accountIds.size > 0
        ? [...calculateBalances(accounts, (await this.movements()).map(entry => entry.movement))]
          .filter(([id]) => accountIds.has(id))
        : [];
      return { preview: displayPreview, candidates, recorded, reviewRows, accountBalances };
    });
  }

  private putSource(
    file: ImportFile, row: Preview['rows'][number], state: ImportState, key: string | null, movementId: string | null,
  ) {
    return this.db.runAsync(
      `INSERT INTO import_rows (batch_id, line, state, fingerprint, source, movement_id) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(batch_id, line) DO UPDATE SET state = excluded.state, fingerprint = excluded.fingerprint,
       source = excluded.source, movement_id = excluded.movement_id`,
      file.id, row.source.line, state, key, JSON.stringify(row.source), movementId,
    );
  }

  private async insertMovement(movement: Movement, tag: string) {
    const [account, other] = movementAccounts(movement);
    await this.db.runAsync(
      'INSERT INTO movements (id, account_id, other_account_id, category_id, payload, tag) VALUES (?, ?, ?, ?, ?, ?)',
      movement.id, account, other, categoryId(movement), storedPayload(movement), tag,
    );
    await this.stampCreator(movement.id);
  }

  /**
   * P8-01: a movement written on this device to an account of a shared space records who wrote it: this device's member
   * of that space. An existing author is kept, so an edit does not take the movement away from the person who made it.
   */
  private stampCreator(movementId: string) {
    return this.db.runAsync(
      `UPDATE movements SET created_by = (
         SELECT l.member_id FROM space_links l JOIN accounts a ON a.space_id = l.space_id
         WHERE a.id IN (movements.account_id, movements.other_account_id) ORDER BY a.id LIMIT 1
       ) WHERE id = ? AND created_by IS NULL`,
      movementId,
    );
  }

  /** The palette tint a new category of this kind gets: the least used among its active siblings. */
  private async freeCategoryColor(type: 'expense' | 'income', except?: string) {
    const rows = await this.db.getAllAsync<{ color: string | null }>(
      'SELECT color FROM categories WHERE type = ? AND archived = 0 AND id IS NOT ?', type, except ?? null,
    );
    return nextCategoryColor(rows.map(row => row.color));
  }

  private async ensureCategory(name: string, type: 'expense' | 'income') {
    const [existing] = await this.db.getAllAsync<{ id: string }>('SELECT id FROM categories WHERE type = ? AND name = ?', type, name);
    if (existing) return existing.id;
    await this.db.runAsync(
      'INSERT INTO categories (id, name, type, color) VALUES (?, ?, ?, ?) ON CONFLICT(type, name) DO NOTHING',
      this.createId(), name, type, await this.freeCategoryColor(type),
    );
    const [stored] = await this.db.getAllAsync<{ id: string }>(
      'SELECT id FROM categories WHERE type = ? AND name = ?', type, name,
    );
    return stored.id;
  }

  createCategory(name: string, type: 'expense' | 'income') {
    return this.atomic(async () => {
      const trimmed = name.trim();
      if (!trimmed) throw new Error('Category name is required');
      const [archived] = await this.db.getAllAsync('SELECT 1 FROM categories WHERE name = ? AND type = ? AND archived = 1', trimmed, type);
      if (archived) throw new Error('Category is archived');
      return this.ensureCategory(trimmed, type);
    });
  }

  moveCategory(id: string, offset: -1 | 1) {
    return this.atomic(async () => {
      const rows = await this.db.getAllAsync<{ id: string }>(
        'SELECT id FROM categories WHERE archived = 0 AND type = (SELECT type FROM categories WHERE id = ?) ORDER BY sort_order, name, id', id,
      );
      const index = rows.findIndex(row => row.id === id);
      const next = index + offset;
      if (index < 0 || next < 0 || next >= rows.length) return;
      [rows[index], rows[next]] = [rows[next], rows[index]];
      for (const [position, row] of rows.entries()) {
        await this.db.runAsync('UPDATE categories SET sort_order = ? WHERE id = ?', position + 1, row.id);
      }
    });
  }

  /** Stores the order of the categories of one kind, as dragged on the Categorie page. Unknown or archived ids are ignored. */
  saveCategoryOrder(ids: readonly string[]) {
    return this.atomic(async () => {
      if (!ids.length) return;
      const [first] = await this.db.getAllAsync<{ type: string }>('SELECT type FROM categories WHERE id = ?', ids[0]);
      if (!first) throw new Error('Category is no longer available');
      const rows = await this.db.getAllAsync<{ id: string }>(
        'SELECT id FROM categories WHERE archived = 0 AND type = ? ORDER BY sort_order, name, id', first.type,
      );
      const known = new Set(rows.map(row => row.id));
      const ordered = [...ids.filter(id => known.has(id)), ...rows.map(row => row.id).filter(id => !ids.includes(id))];
      for (const [position, id] of ordered.entries()) {
        await this.db.runAsync('UPDATE categories SET sort_order = ? WHERE id = ?', position + 1, id);
      }
    });
  }

  setCategoryArchived(id: string, archived: boolean) {
    return this.atomic(async () => {
      const [category] = await this.db.getAllAsync('SELECT 1 FROM categories WHERE id = ?', id);
      if (!category) throw new Error('Category is no longer available');
      await this.db.runAsync('UPDATE categories SET archived = ? WHERE id = ?', archived ? 1 : 0, id);
    });
  }

  mergeCategories(sourceId: string, targetId: string, countAsInterest?: boolean) {
    return this.atomic(async () => {
      const categories = await this.db.getAllAsync<CategoryRow>('SELECT * FROM categories WHERE id IN (?, ?)', sourceId, targetId);
      const source = categories.find(category => category.id === sourceId);
      const target = categories.find(category => category.id === targetId);
      if (sourceId === targetId || !source || !target || target.archived || source.type !== target.type) {
        throw new Error('Choose a different active category of the same type');
      }

      // Split movements name the category inside their parts too (P7-02): two parts that end up in the target add up.
      const movements = await this.db.getAllAsync<StoredMovement>(
        "SELECT payload, tag, revision FROM movements WHERE category_id = ? OR payload LIKE '%\"categoryParts\"%'", sourceId,
      );
      for (const row of movements) {
        const movement = readMovement(row);
        if (movement.type !== 'expense' && movement.type !== 'income') continue;
        const changed = replaceCategory(movement, sourceId, targetId);
        if (changed === movement) continue;
        await this.db.runAsync('UPDATE movements SET category_id = ?, payload = ? WHERE id = ?', categoryId(changed), JSON.stringify(changed), movement.id);
      }

      const budgets = await this.db.getAllAsync<Budget>(
        'SELECT * FROM budgets WHERE category_id IN (?, ?)', sourceId, targetId,
      );
      // A limit continues across months. Rebuild only affected currencies at each change boundary.
      const currencies = new Set(budgets.filter(row => row.category_id === sourceId).map(row => row.currency));
      for (const currency of currencies) {
        const rows = budgets.filter(row => row.currency === currency);
        const months = [...new Set(rows.flatMap(row => row.ends_month ? [row.month, row.ends_month] : [row.month]))].sort();
        const combined: Budget[] = [];
        for (const [index, month] of months.entries()) {
          const active = budgetsForMonth(rows, month);
          if (!active.length) continue;
          const amount = moneyFromMinorUnits(active.reduce((sum, row) => sum + row.limit_minor, 0), currency);
          const ends = months[index + 1] ?? null;
          const previous = combined.at(-1);
          if (previous?.ends_month === month && previous.limit_minor === amount.minorUnits) previous.ends_month = ends;
          else combined.push({ id: JSON.stringify([month, currency, targetId]), month, currency,
            category_id: targetId, limit_minor: amount.minorUnits, ends_month: ends });
        }
        await this.db.runAsync('DELETE FROM budgets WHERE category_id IN (?, ?) AND currency = ?', sourceId, targetId, currency);
        for (const row of combined) {
          await this.db.runAsync('INSERT INTO budgets (id, month, currency, category_id, limit_minor, ends_month) VALUES (?, ?, ?, ?, ?, ?)',
            row.id, row.month, row.currency, row.category_id, row.limit_minor, row.ends_month);
        }
      }
      await this.db.runAsync('UPDATE merchant_rules SET category_id = ? WHERE category_id = ?', targetId, sourceId);
      if (source.type === 'expense') {
        const drafts = await this.db.getAllAsync<Pick<DraftRow, 'id' | 'details'>>(
          "SELECT id, details FROM payment_drafts WHERE status = 'pending'",
        );
        for (const draft of drafts) {
          const details = JSON.parse(draft.details) as DraftDetails;
          if (details.category !== source.name) continue;
          await this.db.runAsync('UPDATE payment_drafts SET details = ? WHERE id = ?', JSON.stringify({ ...details, category: target.name }), draft.id);
        }
      }
      const preferences = await this.readPreferences();
      const last = source.type === 'expense' ? 'last_category_expense' : 'last_category_income';
      if (preferences[last] === sourceId) await this.writePreference(last, targetId);
      if (source.type === 'income') {
        const ids = parseInterestCategories(preferences.interest_categories);
        if (ids.has(sourceId) !== ids.has(targetId) && countAsInterest === undefined) {
          throw new Error('Choose how to classify the merged income');
        }
        ids.delete(sourceId);
        if (countAsInterest === true) ids.add(targetId);
        if (countAsInterest === false) ids.delete(targetId);
        if (ids.size) await this.writePreference('interest_categories', parsePreference('interest_categories', [...ids].join(',')));
        else await this.db.runAsync("DELETE FROM preferences WHERE key = 'interest_categories'");
      }
      await this.db.runAsync('DELETE FROM categories WHERE id = ?', sourceId);
    });
  }

  renameCategory(id: string, name: string) {
    return this.atomic(async () => {
      const trimmed = name.trim();
      if (!trimmed) throw new Error('Category name is required');
      const [current] = await this.db.getAllAsync<{ type: string; name: string }>('SELECT type, name FROM categories WHERE id = ?', id);
      if (!current) throw new Error('Category is no longer available');
      const [clash] = await this.db.getAllAsync('SELECT 1 FROM categories WHERE type = ? AND name = ? AND id <> ?', current.type, trimmed, id);
      if (clash) throw new Error('Category name already used');
      await this.db.runAsync('UPDATE categories SET name = ? WHERE id = ?', trimmed, id);
      // Pending payments name their category: follow the rename, or confirming one would recreate the old name (V2-13 B07).
      if (current.type === 'expense' && current.name !== trimmed) {
        const drafts = await this.db.getAllAsync<Pick<DraftRow, 'id' | 'details'>>(
          "SELECT id, details FROM payment_drafts WHERE status = 'pending'",
        );
        for (const draft of drafts) {
          const details = JSON.parse(draft.details) as DraftDetails;
          if (details.category !== current.name) continue;
          await this.db.runAsync('UPDATE payment_drafts SET details = ? WHERE id = ?', JSON.stringify({ ...details, category: trimmed }), draft.id);
        }
      }
    });
  }

  /** Stores the icon and colour chosen for a category. A null icon falls back to the one derived from the name; a null colour gets a free palette tint. */
  setCategoryStyle(id: string, icon: string | null, color: string | null) {
    return this.atomic(async () => {
      if (icon !== null && !/^[A-Za-z_]{1,40}$/.test(icon)) throw new Error('Invalid icon');
      if (color !== null && !/^#[0-9A-Fa-f]{6}$/.test(color)) throw new Error('Invalid colour');
      const [current] = await this.db.getAllAsync('SELECT 1 FROM categories WHERE id = ?', id);
      if (!current) throw new Error('Category is no longer available');
      const [{ type }] = await this.db.getAllAsync<{ type: 'expense' | 'income' }>('SELECT type FROM categories WHERE id = ?', id);
      const stored = color === null ? await this.freeCategoryColor(type, id) : canonicalCategoryColor(color);
      await this.db.runAsync('UPDATE categories SET icon = ?, color = ? WHERE id = ?', icon, stored, id);
    });
  }

  /** Removes a category that no movement or budget uses. */
  deleteCategory(id: string) {
    return this.atomic(async () => {
      const [used] = await this.db.getAllAsync(
        'SELECT 1 FROM movements WHERE category_id = ? UNION ALL SELECT 1 FROM budgets WHERE category_id = ? LIMIT 1', id, id,
      );
      if (used) throw new Error('Category is in use');
      const split = await this.db.getAllAsync<StoredMovement>("SELECT payload FROM movements WHERE payload LIKE '%\"categoryParts\"%'");
      if (split.some(row => movementCategoryIds(readMovement(row)).includes(id))) throw new Error('Category is in use');
      await this.db.runAsync('DELETE FROM merchant_rules WHERE category_id = ?', id);
      const preferences = await this.readPreferences();
      for (const key of ['last_category_expense', 'last_category_income'] as const) {
        if (preferences[key] === id) await this.db.runAsync('DELETE FROM preferences WHERE key = ?', key);
      }
      const interestIds = parseInterestCategories(preferences.interest_categories);
      if (interestIds.delete(id)) {
        if (interestIds.size) await this.writePreference('interest_categories', parsePreference('interest_categories', [...interestIds].join(',')));
        else await this.db.runAsync("DELETE FROM preferences WHERE key = 'interest_categories'");
      }
      await this.db.runAsync('DELETE FROM categories WHERE id = ?', id);
    });
  }

  saveAccountOrder(ids: string[], migrate = false) {
    return this.atomic(async () => {
      if (migrate && (await this.db.getAllAsync('SELECT 1 FROM accounts WHERE sort_order IS NOT NULL LIMIT 1')).length) return;
      for (const [index, id] of ids.entries()) {
        await this.db.runAsync('UPDATE accounts SET sort_order = ? WHERE id = ?', index, id);
      }
    });
  }

  setAccountFavorite(id: string, favorite: boolean) {
    return this.atomic(() => this.db.runAsync('UPDATE accounts SET favorite = ? WHERE id = ?', Number(favorite), id));
  }

  claimRateRefresh(day: string) {
    return this.atomic(async () => {
      if ((await this.db.getAllAsync('SELECT day FROM rate_refresh WHERE day=?', day)).length) return false;
      await this.db.runAsync('DELETE FROM rate_refresh');
      await this.db.runAsync('INSERT INTO rate_refresh VALUES (?)', day);
      return true;
    });
  }

  saveAccountDetails(input: {
    id: string; name: string; kind: NonNullable<LedgerAccount['kind']>; description: string; favorite: boolean;
    include: boolean; icon: string; color: string; balance: Money; expectedBalance?: number; date: string; manualRate: string;
    investment?: { value?: Money; maturesOn: string | null; maturity: Money | null };
    expectedCurrency?: CurrencyCode; expectedGeneration?: number;
  }) {
    return this.atomic(async () => {
      if (input.expectedGeneration !== undefined) await this.assertArchiveGeneration(input.expectedGeneration);
      const date = parseAccountingDate(input.date);
      const { currency, minorUnits } = moneyFromMinorUnits(input.balance.minorUnits, parseCurrencyCode(input.balance.currency));
      const investment = input.investment;
      if (investment && input.kind !== 'investment') throw new Error('Not an investment account');
      const current = (await this.accounts()).find(account => account.id === input.id);
      if (!input.name.trim() || Boolean(current) !== (input.expectedBalance !== undefined)) {
        throw new Error('Invalid account details');
      }
      if (input.expectedCurrency !== undefined && current?.currency !== input.expectedCurrency) throw new Error('Account currency changed');
      // A new currency relabels the movements in the same transaction, so a failure below leaves the old one in place.
      if (current && current.currency !== currency) await this.relabelAccountCurrency(input.id, currency);
      // The adjustment is dated `date`: it is measured on the balance of that day, without movements written for later
      // days, as "Bilancio" does (V2-13 B08).
      const movements = (await this.movements()).map(entry => entry.movement);
      const balance = current
        ? calculateBalances(await this.accounts(), movements.filter(movement => movement.date <= date)).get(input.id)!.minorUnits : 0;
      if (current && balance !== input.expectedBalance) throw new Error('Account balance changed');
      await this.db.runAsync(`INSERT INTO accounts(id,name,type,currency,kind,description,favorite,include_in_total,icon,color)
        VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,type=excluded.type,kind=excluded.kind,
        description=excluded.description,favorite=excluded.favorite,include_in_total=excluded.include_in_total,icon=excluded.icon,color=excluded.color`,
        input.id,input.name.trim(),input.kind === 'card' ? 'liability' : 'asset',currency,input.kind,input.description.trim(),
        Number(input.favorite),Number(input.include),input.icon,input.color);
      if (balance !== minorUnits) {
        await this.insertMovement({ id: this.createId(), type: current ? 'adjustment' : 'opening', accountId: input.id,
          date, amount: moneyFromMinorUnits(minorUnits - balance,currency), note: current ? 'Rettifica di riconciliazione' : 'Saldo iniziale' }, '');
      }
      const [old] = await this.db.getAllAsync<{units_per_eur: string}>('SELECT units_per_eur FROM reference_rates WHERE account_id=?',input.id);
      if ((old?.units_per_eur ?? '') !== input.manualRate) {
        await this.db.runAsync('DELETE FROM reference_rates WHERE account_id=?',input.id);
        if (input.manualRate) {
          const quote = parseReferenceQuote(date,currency,input.manualRate,'manual');
          await this.db.runAsync("INSERT INTO reference_rates(account_id,date,currency,units_per_eur,source) VALUES(?,?,?,?,'manual')",
            input.id,date,currency,quote.unitsPerEuro);
        }
      }
      if (investment) {
        if (investment.value) await this.writeValuation(input.id, currency, date, investment.value);
        await this.writeMaturity(input.id, currency, investment.maturesOn, investment.maturity);
        await this.writePreference('investments_enabled', '1');
      }
      await this.assertBalances();
    });
  }

  /**
   * Changes the currency of an account, for an account created or imported with the wrong one: every movement of the
   * account keeps its figures and takes the new currency (transfers change only their side). Currencies with a different
   * number of decimals are refused when the archive already stores amounts in the account's currency for that account,
   * including pending drafts.
   */
  changeAccountCurrency(id: string, currency: string) {
    return this.atomic(() => this.relabelAccountCurrency(id, currency));
  }

  private async relabelAccountCurrency(id: string, currency: string) {
    const next = parseCurrencyCode(currency);
    const account = (await this.accounts()).find(item => item.id === id);
    if (!account) throw new Error('Unknown account');
    if (account.currency === next) return;
    const rows = await this.db.getAllAsync<{ id: string; payload: string }>(
      'SELECT id, payload FROM movements WHERE account_id = ? OR other_account_id = ?', id, id);
    if (currencyDecimals[account.currency] !== currencyDecimals[next]) {
      const [dependentAmount] = await this.db.getAllAsync(
        `SELECT 1 FROM recurrences WHERE account_id = ?
         UNION ALL SELECT 1 FROM account_valuations WHERE account_id = ?
         UNION ALL SELECT 1 FROM savings_goals WHERE account_id = ?
         UNION ALL SELECT 1 FROM reconciliations WHERE account_id = ?
         UNION ALL SELECT 1 FROM forecast_scenarios WHERE account_id = ?
         UNION ALL SELECT 1 FROM securities WHERE account_id = ?
         LIMIT 1`, id, id, id, id, id, id,
      );
      if (rows.length || account.maturityMinor != null || dependentAmount) throw new Error('Different decimals');
    }
    const relabel = (money: Money) => moneyFromMinorUnits(money.minorUnits, next);
    const drafts = await this.db.getAllAsync<Pick<DraftRow, 'id' | 'details'>>(
      "SELECT id, details FROM payment_drafts WHERE status = 'pending'",
    );
    for (const draft of drafts) {
      const details = JSON.parse(draft.details) as DraftDetails;
      if (details.accountId !== id || details.amount?.currency !== account.currency) continue;
      if (currencyDecimals[account.currency] !== currencyDecimals[next]) throw new Error('Different decimals');
      await this.db.runAsync('UPDATE payment_drafts SET details = ? WHERE id = ?',
        JSON.stringify({ ...details, amount: relabel(details.amount) }), draft.id);
    }
    for (const row of rows) {
      const movement = readMovement(row);
      const changed: Movement = movement.type === 'transfer' ? {
        ...movement,
        fromAmount: movement.fromAccountId === id ? relabel(movement.fromAmount) : movement.fromAmount,
        toAmount: movement.toAccountId === id ? relabel(movement.toAmount) : movement.toAmount,
      } : { ...movement, amount: relabel(movement.amount) };
      await this.db.runAsync('UPDATE movements SET payload = ? WHERE id = ?', JSON.stringify(changed), row.id);
    }
    await this.db.runAsync('UPDATE accounts SET currency = ? WHERE id = ?', next, id);
    await this.db.runAsync('UPDATE securities SET currency = ? WHERE account_id = ?', next, id);
    // A hand-written rate was for the old currency.
    await this.db.runAsync('DELETE FROM reference_rates WHERE account_id = ?', id);
    await this.assertBalances();
    // An expense of this account refunded on an account in another currency would leave the refund in a different
    // currency from its expense, which no backup accepts.
    await this.assertReimbursementIntegrity();
  }

  /** Writes the value of an investment account on a day (one number per account and day, replaced when it exists). */
  saveValuation(accountId: string, date: string, value: Money) {
    return this.atomic(async () => {
      const account = await this.investmentAccount(accountId);
      await this.writeValuation(accountId, account.currency, date, value);
    });
  }

  private async writeValuation(accountId: string, currency: CurrencyCode, date: string, value: Money) {
    const valuation = parseValuation(accountId, date, value.minorUnits);
    if (value.currency !== currency) throw new Error('Valuation currency must match the account');
    await this.db.runAsync(`INSERT INTO account_valuations (account_id, date, value_minor) VALUES (?, ?, ?)
      ON CONFLICT(account_id, date) DO UPDATE SET value_minor = excluded.value_minor`, accountId, valuation.date, valuation.value_minor);
  }

  deleteValuation(accountId: string, date: string) {
    return this.atomic(async () => {
      await this.investmentAccount(accountId);
      await this.db.runAsync('DELETE FROM account_valuations WHERE account_id = ? AND date = ?', accountId, date);
    });
  }

  /** Date and amount the person expects at maturity (both optional): a reminder that never enters a total. */
  saveAccountMaturity(accountId: string, maturesOn: string | null, maturity: Money | null) {
    return this.atomic(async () => {
      const account = await this.investmentAccount(accountId);
      await this.writeMaturity(accountId, account.currency, maturesOn, maturity);
    });
  }

  private async writeMaturity(accountId: string, currency: CurrencyCode, maturesOn: string | null, maturity: Money | null) {
    if (maturity && maturity.currency !== currency) throw new Error('Maturity currency must match the account');
    const parsed = parseMaturity(maturesOn, maturity?.minorUnits ?? null);
    await this.db.runAsync('UPDATE accounts SET matures_on = ?, maturity_minor = ? WHERE id = ?', parsed.maturesOn, parsed.maturityMinor, accountId);
  }

  private async investmentAccount(id: string) {
    const account = (await this.accounts()).find(item => item.id === id);
    if (!account || account.kind !== 'investment') throw new Error('Not an investment account');
    return account;
  }

  saveAccount(input: Pick<LedgerAccount, 'id' | 'name' | 'currency' | 'type'>) {
    return this.atomic(async () => {
      const name = input.name.trim();
      if (!input.id.trim() || !name) throw new Error('Account requires a name and ID');
      parseCurrencyCode(input.currency);
      const existing = (await this.accounts()).find(account => account.id === input.id);
      if (existing && existing.currency !== input.currency) throw new Error('Account currency cannot be changed');
      await this.db.runAsync(
        `INSERT INTO accounts (id, name, currency, type) VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, type = excluded.type`,
        input.id, name, input.currency, input.type,
      );
    });
  }

  renameAccount(id: string, previousName: string, newName: string) {
    return this.atomic(async () => {
      const name = newName.trim();
      if (!name) throw new Error('Account requires a name');
      const [current] = await this.db.getAllAsync<{ name: string }>('SELECT name FROM accounts WHERE id = ?', id);
      if (current?.name === name) return;
      if (!current || current.name !== previousName) throw new Error('Account changed since it was opened');
      await this.db.runAsync('UPDATE accounts SET name = ? WHERE id = ?', name, id);
    });
  }

  /** Hides an account from pickers and totals without touching its history. */
  setAccountArchived(id: string, archived: boolean) {
    return this.atomic(async () => {
      const [current] = await this.db.getAllAsync('SELECT 1 FROM accounts WHERE id = ?', id);
      if (!current) throw new Error('Account is no longer available');
      await this.db.runAsync('UPDATE accounts SET archived = ? WHERE id = ?', archived ? 1 : 0, id);
    });
  }

  saveMovement(input: ManualMovement, tag: string, categoryName: string, expectedRevision?: number, generation = 0, options?: {
    photo?: string;
    rememberMerchant?: boolean;
    shares?: readonly { personId: string; amount: Money }[];
  }) {
    return this.atomic(async () => {
      if (expectedRevision !== undefined) await this.assertArchiveGeneration(generation);
      const [current] = await this.db.getAllAsync<StoredMovement>(
        'SELECT payload, tag, revision FROM movements WHERE id = ?', input.id,
      );
      if (current) {
        const stored = readMovement(current);
        if (stored.type === 'opening' || stored.type === 'adjustment') throw new Error('Reconciliation movement is protected');
        if (stored.privateTransfer) throw new Error('Only the member who made this transfer can change it');
        const [loan] = await this.db.getAllAsync<{ type: LedgerAccount['type'] }>(
          'SELECT a.type FROM personal_loans l JOIN accounts a ON a.id = l.account_id WHERE l.account_id = ?', input.id,
        );
        if (loan && (input.type !== 'transfer' || (loan.type === 'liability' ? input.fromAccountId : input.toAccountId) !== input.id)) {
          throw new Error('The transfer opens a personal loan');
        }
        if (input.type !== 'expense') {
          const [draft] = await this.db.getAllAsync('SELECT 1 FROM payment_drafts WHERE movement_id = ?', input.id);
          if (draft) throw new Error('This movement is linked to a payment draft');
        }
        if (stored.type === 'expense' && (input.type !== 'expense' || input.amount.currency !== stored.amount.currency)) {
          const [share] = await this.db.getAllAsync('SELECT 1 FROM reimbursement_shares WHERE expense_id = ?', input.id);
          if (share) throw new Error('This expense has reimbursement shares in its original currency');
        }
      }
      const accounts = new Map((await this.accounts()).map(account => [account.id, account]));
      getMovementPostings(input, accounts);
      if (current) {
        const [rule] = await this.db.getAllAsync<Recurrence>(
          'SELECT r.* FROM recurrences r JOIN occurrence_exceptions e ON e.recurrence_id = r.id WHERE e.movement_id = ?', input.id,
        );
        if (rule && !canLinkOccurrence(rule, input)) throw new Error('Movement is linked to a calendar occurrence');
      }
      const [allocation] = await this.db.getAllAsync<{ account_id: string }>(
        'SELECT g.account_id FROM savings_allocations a JOIN savings_goals g ON g.id = a.goal_id WHERE a.movement_id = ?',
        input.id,
      );
      if (allocation && (input.type !== 'transfer' || input.toAccountId !== allocation.account_id)) {
        throw new Error('Movement is allocated to a savings goal');
      }
      let movement: ManualMovement = input;
      if (input.type !== 'transfer' && input.categoryParts?.length) {
        // P7-02: parts name existing categories of the movement's type; an archived one may stay only if it was already there.
        const before = current ? new Set(movementCategoryIds(readMovement(current))) : new Set<string>();
        for (const part of input.categoryParts) {
          const [row] = await this.db.getAllAsync<{ type: string; archived: number }>('SELECT type, archived FROM categories WHERE id = ?', part.categoryId);
          if (!row || row.type !== input.type) throw new Error('Category is no longer available');
          if (row.archived && !before.has(part.categoryId)) throw new Error('Category is archived');
        }
        movement = withCategoryParts(input, input.categoryParts);
      } else if (input.type !== 'transfer') {
        const name = categoryName.trim();
        const [archived] = name
          ? await this.db.getAllAsync<{ id: string }>('SELECT id FROM categories WHERE name = ? AND type = ? AND archived = 1', name, input.type)
          : [];
        if (archived && (!current || categoryId(readMovement(current)) !== archived.id)) throw new Error('Category is archived');
        const id = name ? await this.ensureCategory(name, input.type) : undefined;
        const { categoryParts: _single, ...single } = input;
        movement = { ...single, categoryId: id };
      }
      assertCategoryParts(movement);
      const payload = storedPayload(movement);
      if (current?.payload === payload && current.tag === tag) return;
      if (current?.revision !== expectedRevision) throw new Error('Movement changed since it was opened');

      const previousLoanBalances = await this.loanBalancesForChange([movement, ...(current ? [readMovement(current)] : [])]);
      if (!current) {
        await this.insertMovement(movement, tag);
      } else {
        const stored = readMovement(current);
        // A "Bilancio" record describes the movement as it was booked: once its type, account, day or amount change it
        // no longer matches, so it is dropped (the movement stays an ordinary expense or income).
        if (bookedFigures(stored) !== bookedFigures(movement)) {
          await this.db.runAsync('DELETE FROM reconciliations WHERE movement_id = ?', movement.id);
        }
        const [account, other] = movementAccounts(movement);
        const keepSecurity = movement.type === 'income' && stored.type === 'income' && movement.accountId === stored.accountId;
        await this.db.runAsync(
          keepSecurity
            ? 'UPDATE movements SET account_id = ?, other_account_id = ?, category_id = ?, payload = ?, tag = ? WHERE id = ?'
            : 'UPDATE movements SET account_id = ?, other_account_id = ?, category_id = ?, payload = ?, tag = ?, security_id = NULL WHERE id = ?',
          account, other, categoryId(movement), payload, tag, movement.id,
        );
        await this.stampCreator(movement.id);
      }
      if (options?.shares?.length) {
        if (current || movement.type !== 'expense' || new Set(options.shares.map(share => share.personId)).size !== options.shares.length) {
          throw new Error('Choose distinct people on a new expense');
        }
        for (const share of options.shares) await this.writeReimbursementShare(movement, share.personId, share.amount);
      }
      const movements = (await this.movements()).map(entry => entry.movement);
      const balances = calculateBalances([...accounts.values()], movements);
      this.assertLoanBalances(balances, previousLoanBalances);
      assertReimbursements(movements, await this.readReimbursements());
      if (options?.photo) await this.putReceiptPhoto('movement', movement.id, options.photo);
      if (options?.rememberMerchant && movement.type === 'expense' && movement.merchant && movement.categoryId) {
        await this.putMerchantRule(movement.merchant, movement.categoryId);
      }
    });
  }

  deleteMovement(id: string, expectedRevision: number, generation = 0) {
    return this.atomic(async () => {
      await this.assertArchiveGeneration(generation);
      const [current] = await this.db.getAllAsync<StoredMovement>(
        'SELECT payload, tag, revision FROM movements WHERE id = ?', id,
      );
      if (!current) return;
      const movement = readMovement(current);
      if (movement.type === 'opening' || movement.type === 'adjustment' || movement.privateTransfer || current.revision !== expectedRevision) {
        throw new Error('This movement cannot be deleted');
      }
      const [loan] = await this.db.getAllAsync('SELECT account_id FROM personal_loans WHERE account_id = ?', id);
      if (loan) throw new Error('The transfer opens a personal loan');
      const previousLoanBalances = await this.loanBalancesForChange([movement]);
      // A refund still awaited belongs to the expense and goes with it; a share with money already received keeps the
      // expense (the foreign key refuses the delete). A payment confirmed from "Da rivedere" is closed as discarded, so it
      // neither comes back for review nor points at a missing movement (V2-13 B05, B06).
      await this.db.runAsync(
        'DELETE FROM reimbursement_shares WHERE expense_id = ? AND id NOT IN (SELECT share_id FROM reimbursement_receipts)', id,
      );
      await this.db.runAsync("UPDATE payment_drafts SET status = 'discarded', movement_id = NULL WHERE movement_id = ?", id);
      // An expense or income booked by "Bilancio" carries the record of that check: it goes with the movement.
      await this.db.runAsync('DELETE FROM reconciliations WHERE movement_id = ?', id);
      // A due date paid with this movement goes back to "to pay"; money set aside for a goal with this transfer is no
      // longer set aside; a refund received with this income is awaited again. Without this the foreign keys refuse.
      await this.db.runAsync('DELETE FROM occurrence_exceptions WHERE movement_id = ? AND amount_minor IS NULL', id);
      await this.db.runAsync('UPDATE occurrence_exceptions SET movement_id = NULL WHERE movement_id = ?', id);
      await this.db.runAsync('DELETE FROM savings_allocations WHERE movement_id = ?', id);
      await this.db.runAsync('DELETE FROM reimbursement_receipts WHERE payment_id = ?', id);
      // A dividend imported from the broker can be imported again once deleted.
      await this.db.runAsync('DELETE FROM broker_imports WHERE movement_id = ?', id);
      await this.db.runAsync('DELETE FROM movements WHERE id = ?', id);
      await this.db.runAsync("DELETE FROM local_receipt_photos WHERE owner_type = 'movement' AND owner_id = ?", id);
      const balances = await this.assertBalances();
      this.assertLoanBalances(balances, previousLoanBalances);
    });
  }

  /**
   * P7-03: renames the tag `fromKey` (see tagKey) to `to` in every movement and pending payment, in one transaction.
   * A movement that already has the target tag keeps it once (merge). Returns how many movements changed.
   */
  renameTag(fromKey: string, to: string, generation = 0) {
    return this.atomic(async () => {
      await this.assertArchiveGeneration(generation);
      if (!fromKey || !validTagName(to)) throw new Error('Choose a tag name of one word');
      const rows = await this.db.getAllAsync<{ id: string; tag: string }>("SELECT id, tag FROM movements WHERE tag <> ''");
      // Merging into a tag that already exists keeps one of its spellings ("Casa" typed onto #casa stays #casa) unless
      // the name given is itself one of them (the screen passes the spelling it shows).
      const targetKey = tagKey(to);
      if (targetKey !== fromKey) {
        const spellings = rows.flatMap(row => movementTags(row.tag)).filter(tag => tag.key === targetKey).map(tag => tag.label);
        if (spellings.length && !spellings.includes(to.replace(/^#+/, '').trim())) to = spellings[0]!;
      }
      let changed = 0;
      for (const row of rows) {
        if (!movementTags(row.tag).some(tag => tag.key === fromKey)) continue;
        const tag = renameTagText(row.tag, fromKey, to);
        if (tag === row.tag) continue;
        await this.db.runAsync('UPDATE movements SET tag = ? WHERE id = ?', tag, row.id);
        changed++;
      }
      const drafts = await this.db.getAllAsync<Pick<DraftRow, 'id' | 'details'>>("SELECT id, details FROM payment_drafts WHERE status = 'pending'");
      for (const draft of drafts) {
        const details = JSON.parse(draft.details) as DraftDetails;
        if (!details.tag || !movementTags(details.tag).some(tag => tag.key === fromKey)) continue;
        await this.db.runAsync('UPDATE payment_drafts SET details = ? WHERE id = ?',
          JSON.stringify({ ...details, tag: renameTagText(details.tag, fromKey, to) }), draft.id);
      }
      return changed;
    });
  }

  updateMovementMetadata(
    selection: readonly { id: string; revision: number }[],
    changes: { tag?: string; categoryId?: string | null },
    generation = 0,
  ) {
    return this.atomic(async () => {
      await this.assertArchiveGeneration(generation);
      if (changes.tag === undefined && changes.categoryId === undefined) return;
      const categories = changes.categoryId
        ? await this.db.getAllAsync<{ type: string }>('SELECT type FROM categories WHERE id = ?', changes.categoryId)
        : [];
      if (changes.categoryId && categories.length === 0) throw new Error('Category is no longer available');
      for (const { id, revision } of selection) {
        const [current] = await this.db.getAllAsync<StoredMovement>(
          'SELECT payload, tag, revision FROM movements WHERE id = ?', id,
        );
        if (!current || current.revision !== revision) throw new Error('A selected movement changed');
        let movement = readMovement(current);
        if (movement.privateTransfer) throw new Error('This movement cannot be edited');
        if (changes.categoryId !== undefined) {
          if (movement.type !== 'expense' && movement.type !== 'income') throw new Error('This movement has no category');
          if (categories[0] && categories[0].type !== movement.type) throw new Error('Category does not match the movement');
          // One category for the whole movement: a split goes back to a single category (P7-02).
          const { categoryParts: _parts, ...single } = movement;
          movement = { ...single, categoryId: changes.categoryId ?? undefined };
        }
        const tag = changes.tag ?? current.tag;
        const payload = JSON.stringify(movement);
        if (payload === current.payload && tag === current.tag) continue;
        await this.db.runAsync('UPDATE movements SET category_id = ?, payload = ?, tag = ? WHERE id = ?',
          categoryId(movement), payload, tag, id,
        );
      }
    });
  }

  confirmImport(file: ImportFile, acceptOverlapLines: readonly number[] = []): Promise<ImportOutcome> {
    return this.atomic(async () => {
      const { preview, existing, overlaps } = await this.assess(file);
      if (preview.status !== 'preview' || preview.totals.status !== 'ready') {
        throw new Error('This preview cannot be imported');
      }
      for (const row of preview.rows) {
        const choices = file.choices?.[row.source.line];
        if (!choices || existing.get(row.source.line)?.state === 'recorded') continue;
        if (row.status === 'invalid' || (row.status === 'review' && row.ambiguousAccounts.some(choice => choices[choice.column]))) {
          throw new Error('Review the selected import accounts again');
        }
      }
      await this.db.runAsync(
        'INSERT INTO import_batches (id, filename, created_at) VALUES (?, ?, ?) ON CONFLICT(id) DO NOTHING',
        file.id, file.name, new Date().toISOString(),
      );
      const outcome = { written: 0, skipped: 0, invalid: 0, review: 0 };
      const accepted = new Set(acceptOverlapLines);
      const accounts = new Map(preview.accounts.map(account => [account.id, account]));
      const accountIds = new Map<string, string>();
      const categories = new Map(preview.categories.map(category => [category.id, category]));

      for (const row of preview.rows) {
        const previous = existing.get(row.source.line);
        if (previous?.state === 'recorded') {
          outcome.skipped++;
          continue;
        }
        if (row.status !== 'ready') {
          outcome[row.status]++;
          if (previous?.state !== 'undone') await this.putSource(file, row, row.status, null, null);
          continue;
        }
        const key = fingerprint(row);
        if (previous?.state !== 'undone' && overlaps.has(postingFingerprint(key)) && !accepted.has(row.source.line)) {
          await this.putSource(file, row, 'review', key, null);
          outcome.review++;
          continue;
        }

        const [main, other] = movementAccounts(row.movement);
        for (const ref of [main, other]) {
          if (ref === null || accountIds.has(ref)) continue;
          const account = accounts.get(ref);
          if (!account) throw new Error('Unknown import account');
          const id = account.status === 'existing' ? account.accountId : this.createId();
          if (account.status === 'proposed') {
            await this.db.runAsync('INSERT INTO accounts (id, name, currency, type) VALUES (?, ?, ?, ?)',
              id, account.name, account.currency, 'unclassified');
          }
          accountIds.set(ref, id);
        }
        let movement = remapMovement(row.movement, this.createId(), ref => accountIds.get(ref)!);
        const category = categories.get(categoryId(movement) ?? '');
        if (category && (movement.type === 'expense' || movement.type === 'income')) {
          movement = { ...movement, categoryId: await this.ensureCategory(category.name, category.type) };
        }
        await this.insertMovement(movement, normalizeTag(row.source.tag));
        await this.putSource(file, row, 'recorded', key, movement.id);
        outcome.written++;
      }
      await this.assertBalances();
      return outcome;
    });
  }

  private async putReceiptPhoto(owner: 'movement' | 'draft', id: string, photo: string) {
    await this.db.runAsync(
      'INSERT INTO local_receipt_photos (owner_type, owner_id, photo) VALUES (?, ?, ?) ON CONFLICT(owner_type, owner_id) DO UPDATE SET photo = excluded.photo',
      owner, id, photo,
    );
  }

  receiptPhoto(owner: 'movement' | 'draft', id: string) {
    return this.serial(async () => {
      const [row] = await this.db.getAllAsync<{ photo: string }>(
        'SELECT photo FROM local_receipt_photos WHERE owner_type = ? AND owner_id = ?', owner, id,
      );
      return row?.photo;
    });
  }

  captureDraft(capture: DraftCapture, localPhoto?: string) {
    return this.atomic(async () => {
      if (!capture.externalId.trim()) throw new Error('Draft source key is required');
      validateDraft(capture.details);
      if (capture.source === 'wallet') {
        // P3-02: the same payment delivered twice is one draft; the card picks its account, the shop its category.
        // Only deliveries without a transaction id can be the same payment twice: with an id, the key already says it.
        if (capture.externalId.startsWith('invocation:')) {
          const [existing] = await this.db.getAllAsync<{ id: string }>(
            "SELECT id FROM payment_drafts WHERE source = 'wallet' AND external_id = ?", capture.externalId);
          const recent = existing ? [] : await this.db.getAllAsync<DraftRow>(
            "SELECT * FROM payment_drafts WHERE source = 'wallet' AND external_id LIKE 'invocation:%' ORDER BY rowid DESC LIMIT 50");
          const twin = recent.find(row => isDuplicatePayment(capture.details, [{ source: row.source, original: JSON.parse(row.original) as DraftDetails }]));
          if (twin) return twin.id;
        }
        capture = { ...capture, details: await this.walletDetails(capture.details) };
      }
      const payload = JSON.stringify(capture.details);
      await this.db.runAsync(
        `INSERT INTO payment_drafts (id, source, external_id, original, details, created_at, status)
         VALUES (?, ?, ?, ?, ?, ?, 'pending') ON CONFLICT(source, external_id) DO NOTHING`,
        this.createId(), capture.source, capture.externalId, payload, payload, new Date().toISOString(),
      );
      const [stored] = await this.db.getAllAsync<{ id: string; status: PaymentDraft['status'] }>(
        'SELECT id, status FROM payment_drafts WHERE source = ? AND external_id = ?', capture.source, capture.externalId,
      );
      if (localPhoto && capture.source === 'receipt' && stored.status === 'pending') {
        await this.putReceiptPhoto('draft', stored.id, localPhoto);
      }
      return stored.id;
    });
  }

  /** Account from the card's link, when the currency matches and the account is open; changeable while reviewing. */
  private async walletDetails(details: DraftDetails): Promise<DraftDetails> {
    const preferences = await this.readPreferences();
    const accountId = details.accountId ?? parseWalletCards(preferences.wallet_cards)[cardKey(details.cardAlias ?? '')] ?? null;
    const [account] = accountId ? await this.db.getAllAsync<{ currency: string; archived: number }>(
      'SELECT currency, archived FROM accounts WHERE id = ?', accountId) : [];
    const usable = account && !account.archived && (!details.amount || details.amount.currency === account.currency);
    // The category is proposed by the review screen from the shop's rule (with "come l'ultima volta"), not fixed here.
    return { ...details, accountId: usable ? accountId : details.accountId };
  }

  listDrafts() {
    return this.serial(async () => {
      const rows = await this.db.getAllAsync<DraftRow>('SELECT * FROM payment_drafts ORDER BY rowid DESC');
      return rows.map((row): PaymentDraft => ({
        id: row.id, source: row.source, externalId: row.external_id, details: JSON.parse(row.details),
        original: JSON.parse(row.original), createdAt: row.created_at, status: row.status, movementId: row.movement_id,
      }));
    });
  }

  listMerchantRules() {
    return this.serial(() => this.db.getAllAsync<MerchantRule>(
      `SELECT r.merchant_key, r.label, r.category_id, c.name AS categoryName
       FROM merchant_rules r JOIN categories c ON r.category_id = c.id WHERE c.type = 'expense' ORDER BY r.label`,
    ));
  }

  saveMerchantRule(merchant: string, categoryId: string) {
    return this.atomic(async () => {
      const key = merchantKey(merchant);
      const [category] = await this.db.getAllAsync("SELECT id FROM categories WHERE id = ? AND type = 'expense'", categoryId);
      if (!key || !category) throw new Error('Choose a merchant or alias and an existing expense category');
      await this.putMerchantRule(merchant, categoryId);
    });
  }

  private async putMerchantRule(merchant: string, categoryId: string) {
    const key = merchantKey(merchant);
    if (!key) return;
    await this.db.runAsync(
        `INSERT INTO merchant_rules (merchant_key, label, category_id) VALUES (?, ?, ?)
         ON CONFLICT(merchant_key) DO UPDATE SET label = excluded.label, category_id = excluded.category_id`,
      key, merchant.trim(), categoryId,
    );
  }

  removeMerchantRule(merchant: string) {
    return this.atomic(() => this.db.runAsync('DELETE FROM merchant_rules WHERE merchant_key = ?', merchantKey(merchant)));
  }

  saveDraft(id: string, details: DraftDetails) {
    return this.atomic(async () => {
      validateDraft(details);
      const [draft] = await this.db.getAllAsync<DraftRow>('SELECT * FROM payment_drafts WHERE id = ?', id);
      if (draft?.status !== 'pending') throw new Error('Draft is no longer pending');
      await this.db.runAsync('UPDATE payment_drafts SET details = ? WHERE id = ?', JSON.stringify(details), id);
    });
  }

  discardDraft(id: string) {
    return this.atomic(async () => {
      await this.db.runAsync("UPDATE payment_drafts SET status = 'discarded' WHERE id = ? AND status = 'pending'", id);
      await this.db.runAsync("DELETE FROM local_receipt_photos WHERE owner_type = 'draft' AND owner_id = ?", id);
    });
  }

  resolveDraft(id: string, details: DraftDetails, existingMovementId?: string, suggestedCategoryId?: string) {
    return this.atomic(async () => {
      const [draft] = await this.db.getAllAsync<DraftRow>('SELECT * FROM payment_drafts WHERE id = ?', id);
      if (draft?.movement_id) {
        if (existingMovementId && draft.movement_id !== existingMovementId) throw new Error('Draft already resolved');
        return draft.movement_id;
      }
      if (draft?.status !== 'pending') throw new Error('Draft is no longer pending');
      validateDraft(details);
      const { date, amount, accountId, merchant, category, note } = details;
      let movementId: string;
      let reviewed = details;
      if (existingMovementId) {
        const [stored] = await this.db.getAllAsync<StoredMovement>('SELECT payload FROM movements WHERE id = ?', existingMovementId);
        const original = stored && readMovement(stored);
        if (original?.type !== 'expense' || !matchesExpense(details, original, draft.source === 'receipt' ? 2 : 0)) throw new Error('Existing expense does not match');
        movementId = existingMovementId;
        reviewed = { ...details, accountId: original.accountId, date: original.date };
      } else {
        if (!date || !amount || !accountId) throw new Error('A confirmed draft needs date, amount and account');
        movementId = this.createId();
        const categoryName = category.trim();
        if (suggestedCategoryId) {
          const [current] = await this.db.getAllAsync(
            "SELECT id FROM categories WHERE id = ? AND type = 'expense' AND name = ?", suggestedCategoryId, categoryName,
          );
          if (!current) throw new Error('The suggested category is no longer available');
        }
        const movement: ManualMovement = {
          id: movementId, date, type: 'expense', accountId, amount, note: note || merchant,
          ...(draft.source === 'receipt' && merchant ? { merchant } : {}),
          categoryId: suggestedCategoryId ?? (categoryName ? await this.ensureCategory(categoryName, 'expense') : undefined),
        };
        await this.insertMovement(movement, details.tag ?? '');
        if (draft.source === 'receipt' && movement.categoryId) await this.putMerchantRule(merchant, movement.categoryId);
        await this.assertBalances();
      }
      await this.db.runAsync('UPDATE payment_drafts SET status = ?, movement_id = ?, details = ? WHERE id = ?',
        existingMovementId ? 'matched' : 'confirmed', movementId, JSON.stringify(reviewed), id);
      if (draft.source === 'receipt') {
        await this.db.runAsync(
          `INSERT INTO local_receipt_photos (owner_type, owner_id, photo)
           SELECT 'movement', ?, photo FROM local_receipt_photos WHERE owner_type = 'draft' AND owner_id = ?
           ON CONFLICT(owner_type, owner_id) DO UPDATE SET photo = excluded.photo`, movementId, id,
        );
        await this.db.runAsync("DELETE FROM local_receipt_photos WHERE owner_type = 'draft' AND owner_id = ?", id);
      }
      return movementId;
    });
  }

  private async readReimbursements(): Promise<Reimbursements> {
    const people = await this.db.getAllAsync<Person>('SELECT * FROM people ORDER BY name, id');
    const shares = await this.db.getAllAsync<ReimbursementShare>('SELECT * FROM reimbursement_shares ORDER BY id');
    const receipts = await this.db.getAllAsync<ReimbursementAllocation>('SELECT * FROM reimbursement_receipts ORDER BY payment_id, share_id');
    return { people, shares, receipts };
  }

  openPersonalLoan(input: {
    id: string; person: string; name: string; date: AccountingDate; amount: Money; type: 'liability' | 'asset'; cashAccountId?: string; cashAmount?: Money;
  }) {
    return this.atomic(async () => {
      const personName = input.person.trim().normalize('NFC');
      const name = input.name.trim();
      const { id, date, amount, type, cashAccountId } = input;
      parseAccountingDate(date);
      if (!id.trim() || !personName || !name || (type !== 'asset' && type !== 'liability') || moneyFromMinorUnits(amount.minorUnits, amount.currency).minorUnits <= 0) {
        throw new Error('Invalid debt');
      }
      const cashAmount = input.cashAmount ?? amount;
      const movement: Movement = cashAccountId
        ? { id, type: 'transfer', date, fromAccountId: type === 'liability' ? id : cashAccountId,
            toAccountId: type === 'liability' ? cashAccountId : id,
            fromAmount: type === 'liability' ? amount : cashAmount, toAmount: type === 'liability' ? cashAmount : amount }
        : { id, type: 'opening', date, accountId: id,
            amount: moneyFromMinorUnits(type === 'liability' ? -amount.minorUnits : amount.minorUnits, amount.currency) };
      const [existing] = await this.db.getAllAsync<{ name: string; person: string; payload: string; type: string }>(
        `SELECT a.name, a.type, p.name AS person, m.payload FROM personal_loans d
         JOIN accounts a ON a.id = d.account_id JOIN people p ON p.id = d.person_id
         JOIN movements m ON m.id = a.id WHERE a.id = ?`, id,
      );
      if (existing) {
        if (existing.name === name && existing.person === personName && existing.type === type && existing.payload === JSON.stringify(movement)) return;
        throw new Error('Debt already exists');
      }
      const accounts = new Map((await this.accounts()).filter(account => !account.archived).map(account => [account.id, account]));
      const account: LedgerAccount = { id, name, currency: amount.currency, type, archived: false, openedOn: date };
      accounts.set(id, account);
      getMovementPostings(movement, accounts);
      await this.db.runAsync('INSERT INTO people (id, name) VALUES (?, ?) ON CONFLICT(name) DO NOTHING', this.createId(), personName);
      const [person] = await this.db.getAllAsync<{ id: string }>('SELECT id FROM people WHERE name = ?', personName);
      await this.db.runAsync('INSERT INTO accounts (id, name, currency, type, opened_on) VALUES (?, ?, ?, ?, ?)',
        id, name, amount.currency, type, date);
      await this.db.runAsync('INSERT INTO personal_loans (account_id, person_id) VALUES (?, ?)', id, person.id);
      await this.insertMovement(movement, '');
      await this.assertBalances();
    });
  }

  private async affectedLoans(movements: readonly Movement[]) {
    const affected = new Set(movements.flatMap(movementAccounts));
    const loans = await this.db.getAllAsync<{ id: string; type: LedgerAccount['type'] }>(
      'SELECT a.id, a.type FROM personal_loans l JOIN accounts a ON a.id = l.account_id',
    );
    return loans.filter(loan => affected.has(loan.id));
  }

  private async loanBalancesForChange(movements: readonly Movement[]) {
    const loans = await this.affectedLoans(movements);
    if (!loans.length) return [];
    const balances = await this.assertBalances();
    return loans.map(({ id, type }) => ({ id, sign: type === 'liability' ? 1 : -1, before: balances.get(id)?.minorUnits ?? 0 }));
  }

  private assertLoanBalances(
    balances: ReadonlyMap<string, Money>,
    previous: Awaited<ReturnType<LedgerArchive['loanBalancesForChange']>>,
  ) {
    for (const { id, before, sign } of previous) {
      const after = balances.get(id)?.minorUnits ?? 0;
      if (after * sign > Math.max(0, before * sign)) throw new Error('Payment exceeds remaining loan');
    }
  }

  recordLoanSettlement(input: {
    id: string; loanId: string; cashAccountId: string; date: AccountingDate; amount: Money; cashAmount?: Money;
  }) {
    return this.atomic(async () => {
      const { id, loanId, cashAccountId, date, amount } = input;
      const [loan] = await this.db.getAllAsync('SELECT account_id FROM personal_loans WHERE account_id = ?', loanId);
      const accounts = await this.accounts();
      const loanAccount = accounts.find(account => account.id === loanId && !account.archived);
      if (!loan || !loanAccount || (loanAccount.openedOn && date < loanAccount.openedOn)) throw new Error('Loan unavailable');
      const payable = loanAccount.type === 'liability';
      const cashAmount = input.cashAmount ?? amount;
      const movement: Movement = { id, type: 'transfer', date, fromAccountId: payable ? cashAccountId : loanId,
        toAccountId: payable ? loanId : cashAccountId, fromAmount: payable ? cashAmount : amount, toAmount: payable ? amount : cashAmount };
      const [existing] = await this.db.getAllAsync<StoredMovement>('SELECT payload FROM movements WHERE id = ?', id);
      if (existing?.payload === JSON.stringify(movement)) return;
      if (existing) throw new Error('Payment already exists');
      getMovementPostings(movement, new Map(accounts.filter(account => !account.archived).map(account => [account.id, account])));
      const balances = calculateBalances(accounts, (await this.movements()).map(entry => entry.movement));
      const remaining = (balances.get(loanId)?.minorUnits ?? 0) * (payable ? -1 : 1);
      if (amount.minorUnits > remaining) throw new Error('Payment exceeds remaining loan');
      await this.insertMovement(movement, '');
      await this.assertBalances();
    });
  }

  savePerson(input: Pick<Person, 'id' | 'name'> & { color?: string | null }) {
    return this.atomic(async () => {
      const name = input.name.trim().normalize('NFC');
      if (!input.id.trim() || !name) throw new Error('Name and ID are required');
      if (input.color != null && !/^#[0-9A-Fa-f]{6}$/.test(input.color)) throw new Error('Invalid colour');
      await this.db.runAsync(
        `INSERT INTO people (id, name, color) VALUES (?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, color = COALESCE(excluded.color, people.color)`,
        input.id, name, input.color ?? null,
      );
    });
  }

  loadPreferences() {
    return this.serial(() => this.readPreferences());
  }

  private async readPreferences(): Promise<Preferences> {
    const rows = await this.db.getAllAsync<{ key: string; value: string }>('SELECT key, value FROM preferences ORDER BY key');
    return Object.fromEntries(rows.filter(row => isPreferenceKey(row.key)).map(row => [row.key, row.value])) as Preferences;
  }

  /** Saves one personal default; `null` removes it. Targets must exist when the preference is written. */
  savePreference(key: PreferenceKey, value: string | null) {
    return this.atomic(async () => {
      if (value === null) {
        if (!isPreferenceKey(key)) throw new Error('Invalid preference');
        await this.db.runAsync('DELETE FROM preferences WHERE key = ?', key);
        return;
      }
      const stored = parsePreference(key, value);
      const target = {
        default_account: "SELECT 1 FROM accounts WHERE id = ? AND archived = 0",
        reimbursement_person: 'SELECT 1 FROM people WHERE id = ?',
        last_category_expense: "SELECT 1 FROM categories WHERE id = ? AND type = 'expense'",
        last_category_income: "SELECT 1 FROM categories WHERE id = ? AND type = 'income'",
      }[key as string];
      if (target) {
        const [found] = await this.db.getAllAsync(target, stored);
        if (!found) throw new Error('The preference points to something that does not exist');
      }
      await this.writePreference(key, stored);
    });
  }

  private async writePreference(key: PreferenceKey, value: string) {
    await this.db.runAsync('INSERT INTO preferences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);
  }

  saveReimbursementShare(expenseId: string, personId: string, money: Money, treatment?: ReimbursementTreatment) {
    return this.atomic(async () => {
      const entries = await this.movements();
      const expense = entries.find(entry => entry.movement.id === expenseId)?.movement;
      await this.writeReimbursementShare(expense, personId, money, treatment);
      await this.assertReimbursementIntegrity();
    });
  }

  private async writeReimbursementShare(expense: Movement | undefined, personId: string, money: Money, treatment?: ReimbursementTreatment) {
    moneyFromMinorUnits(money.minorUnits, money.currency);
    if (expense?.type !== 'expense' || expense.amount.currency !== money.currency) throw new Error('Choose an expense in this currency');
    const id = JSON.stringify([expense.id, personId]);
    const [person] = await this.db.getAllAsync<Person>('SELECT * FROM people WHERE id = ?', personId);
    if (!person) throw new Error('Choose a person');
    const [existing] = await this.db.getAllAsync<ReimbursementShare>('SELECT * FROM reimbursement_shares WHERE id = ?', id);
    const chosen = parseReimbursementTreatment(treatment ?? existing?.treatment ?? person.preferred_treatment);
    await this.db.runAsync(
      `INSERT INTO reimbursement_shares (id, expense_id, person_id, minor_units, treatment) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET minor_units = excluded.minor_units, treatment = excluded.treatment`,
      id, expense.id, personId, money.minorUnits, chosen,
    );
    if (treatment !== undefined) {
      await this.db.runAsync('UPDATE people SET preferred_treatment = ? WHERE id = ?', chosen, personId);
    }
  }

  removeReimbursementShare(id: string) {
    return this.atomic(() => this.db.runAsync('DELETE FROM reimbursement_shares WHERE id = ?', id));
  }

  recordReimbursement(request: ReimbursementRequest) {
    return this.atomic(async () => {
      const { payment, portions } = request;
      if (portions.length === 0 || new Set(portions.map(portion => portion.shareId)).size !== portions.length) {
        throw new Error('Select distinct shares to reimburse');
      }
      if ('amount' in payment) {
        const total = portions.reduce((sum, portion) => sum + BigInt(portion.minorUnits), 0n);
        if (total !== BigInt(payment.amount.minorUnits)) throw new Error('Allocate the whole new payment');
        const movement: Movement = { ...payment, type: 'income' };
        const [stored] = await this.db.getAllAsync<StoredMovement>('SELECT payload FROM movements WHERE id = ?', payment.id);
        if (!stored) await this.insertMovement(movement, '');
        else if (stored.payload !== JSON.stringify(movement)) throw new Error('Payment ID already exists with different details');
      }
      for (const portion of portions) {
        const [previous] = await this.db.getAllAsync<ReimbursementAllocation>(
          'SELECT * FROM reimbursement_receipts WHERE payment_id = ? AND share_id = ?', payment.id, portion.shareId,
        );
        if (previous) {
          if (previous.minor_units !== portion.minorUnits) throw new Error('Unlink existing allocation before correcting it');
          continue;
        }
        await this.db.runAsync('INSERT INTO reimbursement_receipts (payment_id, share_id, minor_units) VALUES (?, ?, ?)',
          payment.id, portion.shareId, portion.minorUnits);
      }
      await this.assertBalances();
      await this.assertReimbursementIntegrity();
    });
  }

  unlinkReimbursement(paymentId: string, shareId: string) {
    return this.atomic(() => this.db.runAsync(
      'DELETE FROM reimbursement_receipts WHERE payment_id = ? AND share_id = ?', paymentId, shareId,
    ));
  }

  private async assertReimbursementIntegrity() {
    assertReimbursements((await this.movements()).map(entry => entry.movement), await this.readReimbursements());
  }

  planning() {
    return this.serial(async () => {
      const budgets = await this.db.getAllAsync<Budget>('SELECT * FROM budgets ORDER BY month DESC, currency, id');
      const goals = await this.db.getAllAsync<SavingsGoal>('SELECT * FROM savings_goals ORDER BY name, id');
      const allocations = await this.db.getAllAsync<SavingsAllocation>('SELECT * FROM savings_allocations');
      return { budgets, goals, allocations, quotes: await this.readReferenceQuotes() };
    });
  }

  private async readReferenceQuotes() {
    const rows = await this.db.getAllAsync<{ date: string; currency: string; units_per_eur: string; source: ReferenceQuote['source'] }>(
      `SELECT r.* FROM reference_rates r
        WHERE r.account_id IS NULL AND r.date = (SELECT MAX(date) FROM reference_rates WHERE currency = r.currency AND account_id IS NULL)
        ORDER BY r.currency`,
    );
    return rows.map(row => parseReferenceQuote(row.date, row.currency, row.units_per_eur, row.source));
  }

  saveBudget(month: string, limit: Money, category: string | null) {
    return this.atomic(async () => {
      parseMonth(month);
      moneyFromMinorUnits(limit.minorUnits, limit.currency);
      if (limit.minorUnits <= 0) throw new Error('Budget must be positive');
      if (category) {
        const [found] = await this.db.getAllAsync("SELECT id FROM categories WHERE id = ? AND type = 'expense'", category);
        if (!found) throw new Error('Budget category must be an expense category');
      }
      await this.stopBudget(month, limit.currency, category);
      await this.db.runAsync(
        'INSERT INTO budgets (id, month, currency, category_id, limit_minor, ends_month) VALUES (?, ?, ?, ?, ?, NULL)',
        JSON.stringify([month, limit.currency, category]), month, limit.currency, category, limit.minorUnits,
      );
    });
  }

  /** Ends the budget from `month` onwards; earlier months keep their limit. */
  endBudget(month: string, currency: string, category: string | null) {
    return this.atomic(async () => {
      parseMonth(month);
      await this.stopBudget(month, parseCurrencyCode(currency), category);
    });
  }

  private async stopBudget(month: string, currency: string, category: string | null) {
    await this.db.runAsync('DELETE FROM budgets WHERE currency = ? AND category_id IS ? AND month >= ?', currency, category, month);
    await this.db.runAsync(
      'UPDATE budgets SET ends_month = ? WHERE currency = ? AND category_id IS ? AND month < ? AND (ends_month IS NULL OR ends_month > ?)',
      month, currency, category, month, month,
    );
  }

  saveSavingsGoal(id: string, name: string, accountId: string, target: Money) {
    return this.atomic(async () => {
      const account = (await this.accounts()).find(account => account.id === accountId);
      if (!id.trim() || !name.trim() || !account || account.currency !== target.currency) throw new Error('Invalid goal');
      if (moneyFromMinorUnits(target.minorUnits, target.currency).minorUnits <= 0) throw new Error('Target must be positive');
      const [existing] = await this.db.getAllAsync<SavingsGoal>('SELECT * FROM savings_goals WHERE id = ?', id);
      if (existing && existing.account_id !== accountId) throw new Error('Goal account cannot be changed');
      await this.db.runAsync(
        `INSERT INTO savings_goals (id, name, account_id, target_minor) VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, target_minor = excluded.target_minor`,
        id, name.trim(), accountId, target.minorUnits,
      );
    });
  }

  setSavingsAllocation(goalId: string, movementId: string, allocate: boolean) {
    return this.atomic(async () => {
      if (!allocate) {
        await this.db.runAsync('DELETE FROM savings_allocations WHERE goal_id = ? AND movement_id = ?', goalId, movementId);
        return;
      }
      const [goal] = await this.db.getAllAsync<SavingsGoal>('SELECT * FROM savings_goals WHERE id = ?', goalId);
      const [row] = await this.db.getAllAsync<StoredMovement>('SELECT payload FROM movements WHERE id = ?', movementId);
      const movement = row && readMovement(row);
      if (!goal || movement?.type !== 'transfer' || movement.toAccountId !== goal.account_id) {
        throw new Error('Allocate a transfer into the goal account');
      }
      const [existing] = await this.db.getAllAsync<SavingsAllocation>('SELECT * FROM savings_allocations WHERE movement_id = ?', movementId);
      if (existing && existing.goal_id !== goalId) throw new Error('Transfer is already allocated');
      await this.db.runAsync(
        'INSERT INTO savings_allocations (goal_id, movement_id) VALUES (?, ?) ON CONFLICT(movement_id) DO NOTHING',
        goalId, movementId,
      );
    });
  }

  cacheReferenceQuotes(quotes: readonly ReferenceQuote[]) {
    return this.atomic(async () => {
      for (const quote of quotes) {
        const valid = parseReferenceQuote(quote.date, quote.currency, quote.unitsPerEuro, quote.source);
        await this.db.runAsync(
          `INSERT INTO reference_rates (date, currency, units_per_eur, source) VALUES (?, ?, ?, ?)
           ON CONFLICT(date, currency) WHERE account_id IS NULL DO UPDATE SET units_per_eur = excluded.units_per_eur, source = excluded.source
           WHERE reference_rates.source <> 'ecb' OR excluded.source = 'ecb'`,
          valid.date, valid.currency, valid.unitsPerEuro, valid.source,
        );
        await this.db.runAsync('DELETE FROM reference_rates WHERE account_id IS NULL AND currency = ? AND date < ?', valid.currency, valid.date);
      }
    });
  }

  private async buildBalanceCheck(accountId: string, date: AccountingDate, reported: Money, kind: BalanceCheck['kind']) {
    parseAccountingDate(date);
    const accounts = await this.accounts();
    const account = accounts.find(entry => entry.id === accountId);
    if (!account || account.currency !== reported.currency) throw new Error('Unknown account or incompatible currency');
    moneyFromMinorUnits(reported.minorUnits, reported.currency);
    const movements = (await this.movements()).map(entry => entry.movement);
    const book = calculateBalances(accounts, movements.filter(movement => movement.date <= date)).get(accountId)!;
    if (kind === 'opening' && movements.some(movement =>
      movementAccounts(movement).includes(accountId) && (movement.date < date || movement.type === 'opening'))) {
      throw new Error('An opening balance must be on or before the first movement and can only be entered once');
    }
    const difference = kind === 'opening' ? reported
      : moneyFromMinorUnits(reported.minorUnits - book.minorUnits, reported.currency);
    return { account, date, kind, reported, book, difference };
  }

  prepareBalanceCheck(accountId: string, date: AccountingDate, reported: Money, kind: BalanceCheck['kind']) {
    return this.serial(async () => ({ ...await this.buildBalanceCheck(accountId, date, reported, kind), id: this.createId() }));
  }

  confirmBalanceCheck(review: BalanceCheck) {
    return this.atomic(async () => {
      const [existing] = await this.db.getAllAsync('SELECT 1 FROM reconciliations WHERE id = ?', review.id);
      if (existing) return;
      const current = await this.buildBalanceCheck(review.account.id, review.date, review.reported, review.kind);
      if (current.book.minorUnits !== review.book.minorUnits || current.difference.minorUnits !== review.difference.minorUnits) {
        throw new Error('Account changed since the balance check');
      }
      let movementId: string | null = null;
      if (current.kind === 'opening' || current.difference.minorUnits !== 0) {
        movementId = this.createId();
        await this.insertMovement({
          id: movementId, type: current.kind, accountId: current.account.id, date: current.date,
          amount: current.difference, note: current.kind === 'opening' ? 'Saldo iniziale' : 'Rettifica di riconciliazione',
        }, '');
      }
      await this.db.runAsync(
        'INSERT INTO reconciliations (id, account_id, date, declared_minor, adjustment_minor, movement_id) VALUES (?, ?, ?, ?, ?, ?)',
        review.id, current.account.id, current.date, current.reported.minorUnits, current.difference.minorUnits, movementId,
      );
      await this.assertBalances();
    });
  }

  /**
   * Brings the account to the balance the person actually sees ("Bilancio"). The difference is booked as an expense
   * (only when the real balance is lower), an income (only when it is higher) or a protected `adjustment` that
   * never appears in the analysis. `expectedBalance` is what was shown on screen: if the account moved since, it fails.
   */
  balanceAccount(input: {
    accountId: string; reported: Money; expectedBalance: number; date: string;
    mode: 'expense' | 'income' | 'adjustment'; categoryName?: string;
  }) {
    return this.atomic(async () => {
      const date = parseAccountingDate(input.date);
      const account = (await this.accounts()).find(entry => entry.id === input.accountId);
      if (!account || account.currency !== input.reported.currency) throw new Error('Unknown account or incompatible currency');
      const reported = moneyFromMinorUnits(input.reported.minorUnits, account.currency);
      // The real balance is the one of that day: movements already written for later dates stay out (V2-13 B08).
      const movements = (await this.movements()).map(entry => entry.movement);
      const current = calculateBalances(await this.accounts(), movements.filter(movement => movement.date <= date)).get(account.id)!.minorUnits;
      if (current !== input.expectedBalance) throw new Error('Account changed since the balance check');
      const difference = reported.minorUnits - current;
      if (difference === 0) return;
      if ((input.mode === 'expense' && difference > 0) || (input.mode === 'income' && difference < 0)) {
        throw new Error('The difference does not match the chosen kind of movement');
      }
      const id = this.createId();
      const amount = moneyFromMinorUnits(input.mode === 'adjustment' ? difference : Math.abs(difference), account.currency);
      if (input.mode === 'adjustment') {
        await this.insertMovement({ id, type: 'adjustment', accountId: account.id, date, amount, note: 'Rettifica di riconciliazione' }, '');
      } else {
        const name = input.categoryName?.trim();
        const categoryId = name ? await this.ensureCategory(name, input.mode) : undefined;
        await this.insertMovement({ id, type: input.mode, accountId: account.id, date, amount, categoryId, note: 'Bilancio' }, '');
      }
      await this.db.runAsync(
        'INSERT INTO reconciliations (id, account_id, date, declared_minor, adjustment_minor, movement_id) VALUES (?, ?, ?, ?, ?, ?)',
        this.createId(), account.id, date, reported.minorUnits, difference, id,
      );
      await this.assertBalances();
    });
  }

  private async buildBackup() {
    const tables = {} as BackupTables;
    for (const table of backupTables) {
      // Columns in the backup order, not the table order: the text must be identical to a backup that went through a
      // merge, or every sync would look like a change and replace the whole archive (reference_rates differs).
      tables[table] = await this.db.getAllAsync<BackupRow>(
        `SELECT ${backupColumns[table].join(', ')} FROM ${table}${table === 'reference_rates' ? " WHERE source='manual'" : ''}`);
    }
    return serializeBackup(tables);
  }

  exportBackup() {
    return this.serial(() => this.buildBackup());
  }

  previousBackup() {
    return this.serial(async () => {
      const [previous] = await this.db.getAllAsync<{ backup: string }>('SELECT backup FROM restore_history WHERE id = 1');
      return previous?.backup ?? null;
    });
  }

  restoreBackup(text: string) {
    return this.atomic(async () => {
      const tables = parseBackup(text);
      await this.rememberBackup(await this.buildBackup());
      await this.replaceBackupTables(tables);
      await this.db.runAsync('DELETE FROM sync_checkpoint WHERE id = 1');
      await this.resetSpaceBases();
    });
  }

  private async readSyncCheckpoint() {
    const [row] = await this.db.getAllAsync<{ state: string }>('SELECT state FROM sync_checkpoint WHERE id = 1');
    return row ? JSON.parse(row.state) as SyncCheckpoint : null;
  }

  syncSnapshot(): Promise<SyncLocalSnapshot> {
    return this.serial(async () => ({ backup: await this.buildBackup(), checkpoint: await this.readSyncCheckpoint() }));
  }

  applySyncCheckpoint(expected: SyncLocalSnapshot, checkpoint: SyncCheckpoint | null, backup = expected.backup, preservePrevious = false) {
    return this.atomic(async () => {
      if (JSON.stringify(await this.readSyncCheckpoint()) !== JSON.stringify(expected.checkpoint)
          || await this.buildBackup() !== expected.backup) return false;
      if (backup !== expected.backup) {
        const tables = parseBackup(backup);
        if (preservePrevious) await this.rememberBackup(expected.backup);
        await this.replaceBackupTables(tables, true);
        // P8-01: adopting the server copy, or a first connection that replaces the local archive, swaps the whole archive
        // for another one: shared rows missing from it are not deletions. Each space then adopts its own server copy.
        // A three-way merge keeps the base: what it removes was removed on one of this person's devices.
        if (preservePrevious || !expected.checkpoint) await this.resetSpaceBases();
      }
      if (checkpoint) {
        await this.db.runAsync('INSERT INTO sync_checkpoint VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET state = excluded.state',
          JSON.stringify(checkpoint));
      } else {
        await this.db.runAsync('DELETE FROM sync_checkpoint WHERE id = 1');
      }
      return true;
    });
  }

  private async rememberBackup(backup: string) {
    await this.db.runAsync(
      'INSERT INTO restore_history (id, backup) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET backup = excluded.backup', backup,
    );
  }

  private async replaceBackupTables(tables: BackupTables, syncing = false) {
    for (const table of [...backupTables].reverse()) {
      await this.db.runAsync(`DELETE FROM ${table}${table === 'reference_rates' ? " WHERE source='manual'" : ''}`);
    }
    for (const table of backupTables) {
      const columns = backupColumns[table];
      const insert = `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`;
      for (const row of tables[table]) {
        await this.db.runAsync(insert, ...columns.map(column => row[column]));
      }
    }
    if (syncing) {
      // A confirmation on another device changes the owner, not the device that stores the photo.
      await this.db.runAsync(`INSERT OR IGNORE INTO local_receipt_photos (owner_type, owner_id, photo)
        SELECT 'movement', d.movement_id, p.photo FROM local_receipt_photos p
        JOIN payment_drafts d ON d.id = p.owner_id
        WHERE p.owner_type = 'draft' AND d.source = 'receipt' AND d.status IN ('confirmed', 'matched')`);
    }
    await this.db.runAsync(`DELETE FROM local_receipt_photos WHERE
      (owner_type = 'movement' AND owner_id NOT IN (SELECT id FROM movements)) OR
      (owner_type = 'draft' AND owner_id NOT IN (SELECT id FROM payment_drafts WHERE status = 'pending'))`);
    await this.assertBalances();
    await this.db.runAsync('UPDATE archive_generation SET value = value + 1 WHERE id = 1');
  }

  private async assertBalances() {
    return calculateBalances(await this.accounts(), (await this.movements()).map(({ movement }) => movement));
  }

  private async buildUndo(batchId: string) {
    const rows = await this.db.getAllAsync<UndoRow>(
      `SELECT m.id, m.payload, m.revision, ir.line,
         (EXISTS(SELECT 1 FROM movement_links WHERE movement_id = m.id)
           OR EXISTS(SELECT 1 FROM savings_allocations WHERE movement_id = m.id)
           OR EXISTS(SELECT 1 FROM reconciliations WHERE movement_id = m.id)
           OR EXISTS(SELECT 1 FROM reimbursement_shares WHERE expense_id = m.id)
           OR EXISTS(SELECT 1 FROM reimbursement_receipts WHERE payment_id = m.id)
           OR EXISTS(SELECT 1 FROM payment_drafts WHERE movement_id = m.id)
           OR EXISTS(SELECT 1 FROM occurrence_exceptions WHERE movement_id = m.id)) AS linked
       FROM import_rows ir JOIN movements m ON m.id = ir.movement_id
       WHERE ir.batch_id = ? AND ir.state = 'recorded' ORDER BY ir.line`, batchId,
    );
    const removable = rows.filter(row => !row.linked && row.revision === 0);
    const accounts = await this.accounts();
    const affected = new Set(removable.flatMap(row => movementAccounts(readMovement(row))));
    const reverse = new Map<string, bigint>();
    const index = new Map(accounts.map(account => [account.id, account]));
    for (const row of removable) {
      for (const { accountId, amount } of getMovementPostings(readMovement(row), index)) {
        reverse.set(accountId, (reverse.get(accountId) ?? 0n) - BigInt(amount.minorUnits));
      }
    }
    const preview: UndoPreview = {
      batchId,
      token: JSON.stringify(rows.map(({ id, revision, linked }) => [id, revision, linked])),
      removable: removable.length,
      protected: rows.length - removable.length,
      protectedRows: rows.filter(row => row.linked || row.revision !== 0)
        .map(row => ({ line: row.line, edited: row.revision !== 0, linked: Boolean(row.linked) })),
      changes: accounts.filter(account => affected.has(account.id)).map(account => {
        const minorUnits = Number(reverse.get(account.id));
        if (!Number.isSafeInteger(minorUnits)) throw new RangeError('Undo delta out of range');
        return { account, amount: { currency: account.currency, minorUnits } };
      }),
    };
    return { preview, removable };
  }

  prepareUndo(batchId: string) {
    return this.serial(async () => (await this.buildUndo(batchId)).preview);
  }

  undo(preview: UndoPreview) {
    return this.atomic(async () => {
      const current = await this.buildUndo(preview.batchId);
      if (preview.token !== current.preview.token) {
        throw new Error('Import changed since the undo preview');
      }
      for (const { id } of current.removable) {
        await this.db.runAsync("UPDATE import_rows SET state = 'undone', movement_id = NULL WHERE movement_id = ?", id);
        await this.db.runAsync('DELETE FROM movements WHERE id = ?', id);
      }
      await this.assertBalances();
      return current.removable.length;
    });
  }
}

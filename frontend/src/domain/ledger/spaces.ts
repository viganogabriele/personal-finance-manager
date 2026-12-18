import type { LedgerAccount, Movement } from './ledger.ts';
import type { CurrencyCode } from './money.ts';

export type SpaceKind = 'personal' | 'shared';
export type SpaceRole = 'owner' | 'editor' | 'viewer';
export type SpaceMemberStatus = 'active' | 'invited' | 'revoked';

export type Space = Readonly<{
  id: string;
  name: string;
  kind: SpaceKind;
  createdAt: string;
  archived: boolean;
}>;

export type SpaceMember = Readonly<{
  spaceId: string;
  memberId: string;
  label: string;
  role: SpaceRole;
  status: SpaceMemberStatus;
  createdAt: string;
}>;

export function canViewSpace(member?: SpaceMember | null): boolean {
  return !!member && member.status === 'active';
}

export function canEditSpace(member?: SpaceMember | null): boolean {
  return !!member && member.status === 'active' && (member.role === 'owner' || member.role === 'editor');
}

export function canManageSpace(member?: SpaceMember | null): boolean {
  return !!member && member.status === 'active' && member.role === 'owner';
}

/**
 * Filters accounts for the active space:
 * - `spaceId == null`: only private personal accounts (`spaceId == null`).
 * - `spaceId` set: only accounts belonging to that shared space.
 */
export function accountsInSpace<T extends Pick<LedgerAccount, 'spaceId'>>(accounts: readonly T[], spaceId: string | null): T[] {
  return spaceId === null
    ? accounts.filter(account => account.spaceId == null)
    : accounts.filter(account => account.spaceId === spaceId);
}

/**
 * Filters movements belonging to accounts in the selected space.
 */
export function movementsInSpace(
  movements: readonly Movement[],
  accounts: readonly Pick<LedgerAccount, 'id' | 'spaceId'>[],
  spaceId: string | null,
): Movement[] {
  const allowed = new Set(accountsInSpace(accounts, spaceId).map(account => account.id));
  return movements.filter(movement =>
    movement.type === 'transfer'
      ? allowed.has(movement.fromAccountId) || allowed.has(movement.toAccountId)
      : allowed.has(movement.accountId),
  );
}

export type MemberSpendingRow = Readonly<{
  /** Null for movements without an author (recorded before the account joined the space, or on an unlinked device). */
  memberId: string | null;
  /** The member's label in the space; null when unknown, so the screen can say "Non assegnato" in its language. */
  label: string | null;
  currency: CurrencyCode;
  spentMinor: number;
  incomeMinor: number;
  /** Number of expenses (the figure the screens show next to the amount spent). */
  count: number;
}>;

/** The members of one space, owner first, then by label. */
export function spaceMemberRows(members: readonly SpaceMember[], spaceId: string): SpaceMember[] {
  const rank = { owner: 0, editor: 1, viewer: 2 } as const;
  return members.filter(member => member.spaceId === spaceId)
    .sort((a, b) => rank[a.role] - rank[b.role] || a.label.localeCompare(b.label) || a.memberId.localeCompare(b.memberId));
}

/**
 * Computes "chi ha speso cosa" (spending and income per member) inside a shared space: one row per member and currency,
 * because amounts in different currencies cannot be added together.
 */
export function memberSpendingBreakdown(
  movements: readonly Movement[],
  accounts: readonly Pick<LedgerAccount, 'id' | 'spaceId'>[],
  members: readonly SpaceMember[],
  spaceId: string,
): MemberSpendingRow[] {
  const labels = new Map(members.filter(m => m.spaceId === spaceId).map(m => [m.memberId, m.label]));
  const scoped = movementsInSpace(movements, accounts, spaceId);
  const totals = new Map<string, { memberId: string | null; label: string | null; currency: CurrencyCode; spentMinor: number; incomeMinor: number; count: number }>();

  for (const movement of scoped) {
    if (movement.type !== 'expense' && movement.type !== 'income') continue;
    const memberId = movement.createdBy ?? null;
    const key = JSON.stringify([memberId, movement.amount.currency]);
    const existing = totals.get(key) ?? {
      memberId,
      label: memberId === null ? null : labels.get(memberId) ?? null,
      currency: movement.amount.currency,
      spentMinor: 0,
      incomeMinor: 0,
      count: 0,
    };
    if (movement.type === 'expense') {
      existing.spentMinor += movement.amount.minorUnits;
      existing.count += 1;
    } else {
      existing.incomeMinor += movement.amount.minorUnits;
    }
    totals.set(key, existing);
  }

  return [...totals.values()].sort((a, b) => a.currency.localeCompare(b.currency) || b.spentMinor - a.spentMinor
    || (a.label ?? '\uffff').localeCompare(b.label ?? '\uffff'));
}

/** The breakdown split by currency, each with its own total spent: the bars compare members within one currency. */
export function spendingByCurrency(rows: readonly MemberSpendingRow[]) {
  const groups = new Map<CurrencyCode, { currency: CurrencyCode; totalMinor: number; rows: MemberSpendingRow[] }>();
  for (const row of rows) {
    const group = groups.get(row.currency) ?? { currency: row.currency, totalMinor: 0, rows: [] };
    group.totalMinor += row.spentMinor;
    group.rows.push(row);
    groups.set(row.currency, group);
  }
  return [...groups.values()];
}

/**
 * Spaces where this device cannot write: its member can only view, or its access was revoked. Their accounts are not
 * offered for new movements (the server would refuse them, and the next sync would undo them).
 */
export function readOnlySpaceIds(
  identities: readonly { spaceId: string; memberId: string; problem: string | null }[],
  members: readonly SpaceMember[],
): Set<string> {
  const result = new Set<string>();
  for (const identity of identities) {
    const member = members.find(item => item.spaceId === identity.spaceId && item.memberId === identity.memberId);
    if (identity.problem === 'revoked' || member?.role === 'viewer' || member?.status === 'revoked') result.add(identity.spaceId);
  }
  return result;
}

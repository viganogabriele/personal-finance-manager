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
  memberId: string;
  label: string;
  currency: CurrencyCode;
  spentMinor: number;
  incomeMinor: number;
  count: number;
}>;

/**
 * Computes "chi ha speso cosa" (spending and income per member) inside a shared space.
 */
export function memberSpendingBreakdown(
  movements: readonly Movement[],
  accounts: readonly Pick<LedgerAccount, 'id' | 'spaceId'>[],
  members: readonly SpaceMember[],
  spaceId: string,
): MemberSpendingRow[] {
  const labels = new Map(members.filter(m => m.spaceId === spaceId).map(m => [m.memberId, m.label]));
  const scoped = movementsInSpace(movements, accounts, spaceId);
  const totals = new Map<string, { memberId: string; label: string; currency: CurrencyCode; spentMinor: number; incomeMinor: number; count: number }>();

  for (const movement of scoped) {
    if (movement.type !== 'expense' && movement.type !== 'income') continue;
    const memberId = movement.createdBy ?? 'unknown';
    const key = `${memberId}:${movement.amount.currency}`;
    const existing = totals.get(key) ?? {
      memberId,
      label: labels.get(memberId) ?? (memberId === 'unknown' ? 'Non assegnato' : memberId),
      currency: movement.amount.currency,
      spentMinor: 0,
      incomeMinor: 0,
      count: 0,
    };
    if (movement.type === 'expense') existing.spentMinor += movement.amount.minorUnits;
    else existing.incomeMinor += movement.amount.minorUnits;
    existing.count += 1;
    totals.set(key, existing);
  }

  return [...totals.values()].sort((a, b) => b.spentMinor - a.spentMinor || a.label.localeCompare(b.label));
}

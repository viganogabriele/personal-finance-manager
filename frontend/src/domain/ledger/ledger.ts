import { type AccountingDate, parseAccountingDate } from './accounting-date.ts';
import { type CurrencyCode, type Money, moneyFromMinorUnits, parseCurrencyCode } from './money.ts';

export type LedgerAccount = Readonly<{
  id: string;
  currency: CurrencyCode;
  name: string;
  type: 'asset' | 'liability' | 'unclassified';
  archived: boolean;
  kind?: 'cash' | 'bank' | 'card' | 'savings' | 'investment' | null;
  description?: string | null;
  icon?: string | null;
  color?: string | null;
  favorite?: number;
  includeInTotal?: number;
  sortOrder?: number | null;
  /** Investment accounts: the maturity date and the amount the person expects then (a reminder, not part of any total). */
  maturesOn?: AccountingDate | null;
  maturityMinor?: number | null;
  /** P8-01: optional shared space id; null/undefined means a private personal account. */
  spaceId?: string | null;
  openedOn?: AccountingDate;
}>;

/** One category's share of a split movement, in the movement's own currency. */
export type CategoryPart = Readonly<{ categoryId: string; minorUnits: number }>;

export type AccountRef = Pick<LedgerAccount, 'id' | 'currency'>;

type MovementDetails = {
  id: string;
  date: AccountingDate;
  note?: string;
  /** P8-01: member identifier/label who recorded this movement in a shared space. */
  createdBy?: string | null;
  /** P8-04: optional security id for dividends, coupons, or broker trades. */
  securityId?: string | null;
  /**
   * P8-01: another member's transfer between its private account and a shared account, as the space sees it (an income
   * or expense without the private side). Only its author changes it.
   */
  privateTransfer?: boolean;
};

export type Movement = Readonly<
  MovementDetails &
    (
      | {
          type: 'expense' | 'income';
          accountId: string;
          amount: Money;
          categoryId?: string;
          /**
           * P7-02: one expense or income split across categories. Present only with two or more parts; the parts add up
           * to `amount` and `categoryId` is the largest part, so code that reads a single category keeps working.
           */
          categoryParts?: readonly CategoryPart[];
          merchant?: string;
        }
      | {
          type: 'transfer';
          fromAccountId: string;
          toAccountId: string;
          fromAmount: Money;
          toAmount: Money;
        }
      | {
          type: 'opening' | 'adjustment';
          accountId: string;
          amount: Money;
        }
    )
>;

export type Posting = Readonly<{ accountId: string; amount: Money }>;

function requireId(id: string) {
  if (!id.trim()) {
    throw new Error('Ledger IDs must be non-empty');
  }
}

function recordMovementId(ids: Set<string>, id: string) {
  if (ids.has(id)) {
    throw new Error('Duplicate movement ID');
  }
  ids.add(id);
}

function requirePositiveAmount(amount: Money) {
  if (amount.minorUnits <= 0) {
    throw new Error('Income, expenses and transfers require positive amounts');
  }
}

function buildPosting(
  accounts: ReadonlyMap<string, AccountRef>,
  accountId: string,
  amount: Money,
  direction: 1 | -1,
): Posting {
  const account = accounts.get(accountId);
  if (!account) {
    throw new Error('Movement references an unknown account');
  }
  if (account.currency !== amount.currency) {
    throw new Error('Movement currency must match the account currency');
  }

  const money = moneyFromMinorUnits(amount.minorUnits, amount.currency);
  return { accountId, amount: direction === 1 ? money : { ...money, minorUnits: -money.minorUnits } };
}

export function getMovementPostings(
  movement: Movement,
  accounts: ReadonlyMap<string, AccountRef>,
): readonly Posting[] {
  requireId(movement.id);
  parseAccountingDate(movement.date);

  switch (movement.type) {
    case 'expense':
    case 'income':
      requirePositiveAmount(movement.amount);
      return [
        buildPosting(
          accounts,
          movement.accountId,
          movement.amount,
          movement.type === 'expense' ? -1 : 1,
        ),
      ];
    case 'transfer':
      requirePositiveAmount(movement.fromAmount);
      requirePositiveAmount(movement.toAmount);
      if (movement.fromAccountId === movement.toAccountId) {
        throw new Error('Transfer accounts must be different');
      }
      if (
        movement.fromAmount.currency === movement.toAmount.currency &&
        movement.fromAmount.minorUnits !== movement.toAmount.minorUnits
      ) {
        throw new Error('Same-currency transfers must have equal amounts');
      }
      return [
        buildPosting(accounts, movement.fromAccountId, movement.fromAmount, -1),
        buildPosting(accounts, movement.toAccountId, movement.toAmount, 1),
      ];
    case 'opening':
    case 'adjustment':
      return [buildPosting(accounts, movement.accountId, movement.amount, 1)];
  }

  throw new Error('Unsupported movement type');
}

export function calculateBalances(
  accounts: readonly AccountRef[],
  movements: readonly Movement[],
): Map<string, Money> {
  const accountsById = new Map<string, AccountRef>();
  for (const account of accounts) {
    requireId(account.id);
    parseCurrencyCode(account.currency);
    if (accountsById.has(account.id)) {
      throw new Error('Duplicate account ID');
    }
    accountsById.set(account.id, account);
  }

  const totals = new Map<string, bigint>();
  const movementIds = new Set<string>();
  const openings = new Set<string>();
  for (const movement of movements) {
    recordMovementId(movementIds, movement.id);

    if (movement.type === 'opening') {
      if (openings.has(movement.accountId)) {
        throw new Error('An account can have only one opening balance');
      }
      openings.add(movement.accountId);
    }

    for (const { accountId, amount } of getMovementPostings(movement, accountsById)) {
      totals.set(accountId, (totals.get(accountId) ?? 0n) + BigInt(amount.minorUnits));
    }
  }

  // Keep the reduction exact even when intermediate sums exceed the safe integer range.
  const balances = new Map<string, Money>();
  for (const { id, currency } of accountsById.values()) {
    balances.set(id, moneyFromMinorUnits(Number(totals.get(id) ?? 0n), currency));
  }
  return balances;
}

export function calculateExpenseTotals(
  movements: readonly Movement[],
  period: Readonly<{ from: AccountingDate; through: AccountingDate }>,
): Map<CurrencyCode, Money> {
  const from = parseAccountingDate(period.from);
  const through = parseAccountingDate(period.through);
  if (from > through) {
    throw new Error('Start date must not be after end date');
  }

  const totals = new Map<CurrencyCode, bigint>();
  const movementIds = new Set<string>();
  for (const movement of movements) {
    recordMovementId(movementIds, movement.id);
    if (movement.type !== 'expense') {
      continue;
    }

    const date = parseAccountingDate(movement.date);
    if (date < from || date > through) {
      continue;
    }

    const { currency, minorUnits } = moneyFromMinorUnits(
      movement.amount.minorUnits,
      movement.amount.currency,
    );
    requirePositiveAmount(movement.amount);
    totals.set(currency, (totals.get(currency) ?? 0n) + BigInt(minorUnits));
  }

  const expenses = new Map<CurrencyCode, Money>();
  for (const [currency, total] of totals) {
    expenses.set(currency, moneyFromMinorUnits(Number(total), currency));
  }
  return expenses;
}

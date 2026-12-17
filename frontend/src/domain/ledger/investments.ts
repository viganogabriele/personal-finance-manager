import { type AccountingDate, parseAccountingDate } from './accounting-date.ts';
import { categorySlices } from './category-parts.ts';
import { getMovementPostings } from './ledger.ts';
import type { AccountRef, LedgerAccount, Movement } from './ledger.ts';
import type { CurrencyCode } from './money.ts';

/** Value a person wrote for an investment account on a day (one number per account, copied from the broker or from Poste). */
export type AccountValuation = Readonly<{ account_id: string; date: string; value_minor: number }>;

export const isInvestmentAccount = (account: Pick<LedgerAccount, 'kind'>) => account.kind === 'investment';

/** What was put into the account (net of withdrawals) up to and including `date`, in minor units: the account balance on that day. */
export function paidOn(accountId: string, movements: readonly Movement[], accounts: ReadonlyMap<string, AccountRef>, date: string) {
  let total = 0n;
  for (const movement of movements) {
    if (movement.date > date) continue;
    for (const posting of getMovementPostings(movement, accounts)) {
      if (posting.accountId === accountId) total += BigInt(posting.amount.minorUnits);
    }
  }
  return Number(total);
}

/**
 * Money the person put in (net of withdrawals) up to and including `date`: transfers, opening balance and adjustments.
 * Income booked on the account (interest, coupons) and expenses (fees) are returns, not contributions, so they stay out.
 */
export function contributedOn(accountId: string, movements: readonly Movement[], accounts: ReadonlyMap<string, AccountRef>, date: string) {
  let total = 0n;
  for (const movement of movements) {
    if (movement.date > date || movement.type === 'income' || movement.type === 'expense') continue;
    for (const posting of getMovementPostings(movement, accounts)) {
      if (posting.accountId === accountId) total += BigInt(posting.amount.minorUnits);
    }
  }
  return Number(total);
}

/**
 * The account's value on `asOf`: the latest valuation up to that day plus the net deposits made after it, so a new deposit
 * never looks like a loss. Without a valuation the account counts at what was paid in. Never below zero.
 */
export function investmentValue(
  valuations: readonly Pick<AccountValuation, 'date' | 'value_minor'>[],
  paid: (date: string) => number,
  asOf: string,
) {
  let latest: Pick<AccountValuation, 'date' | 'value_minor'> | undefined;
  for (const valuation of valuations) {
    if (valuation.date <= asOf && (!latest || valuation.date > latest.date)) latest = valuation;
  }
  if (!latest) return { value: Math.max(0, paid(asOf)), valuedOn: null as string | null };
  return { value: Math.max(0, latest.value_minor + paid(asOf) - paid(latest.date)), valuedOn: latest.date as string | null };
}

export function firstAccountDate(accountId: string, firstPosting: string | undefined,
  valuations: readonly Pick<AccountValuation, 'account_id' | 'date'>[]) {
  let first = firstPosting;
  for (const row of valuations) {
    if (row.account_id === accountId && (!first || row.date < first)) first = row.date;
  }
  return first;
}

/** Whole years and months from `from` to `to` (a day that has not come yet counts as the month before). */
export function timeUntil(from: string, to: string) {
  const start = parseAccountingDate(from);
  const end = parseAccountingDate(to);
  if (end <= start) return { past: true, years: 0, months: 0, totalMonths: 0 };
  let months = (Number(end.slice(0, 4)) - Number(start.slice(0, 4))) * 12 + Number(end.slice(5, 7)) - Number(start.slice(5, 7));
  // The last day of a short month completes the month (31 Jan → 28 Feb is one month).
  const endDay = Number(end.slice(8, 10));
  const endMonthLength = new Date(Date.UTC(Number(end.slice(0, 4)), Number(end.slice(5, 7)), 0)).getUTCDate();
  if (endDay < Number(start.slice(8, 10)) && endDay < endMonthLength) months -= 1;
  months = Math.max(0, months);
  return { past: false, years: Math.floor(months / 12), months: months % 12, totalMonths: months };
}

/** Percentage in hundredths (basis points), rounded half away from zero; null when nothing was paid in. */
export function basisPoints(gain: number, paid: number) {
  if (paid <= 0) return null;
  const exact = BigInt(gain);
  const scaled = ((exact < 0n ? -exact : exact) * 10000n * 2n + BigInt(paid)) / (BigInt(paid) * 2n);
  return exact < 0n ? -Number(scaled) : Number(scaled);
}

export type InvestmentSummary = Readonly<{
  /** Deposits minus withdrawals: always known, always the cautious figure. */
  paid: number;
  /** Value today, gross and before tax. Equal to `paid` until a valuation is written. */
  value: number;
  /** Day of the valuation behind `value`, or null when the account counts at what was paid in. */
  valuedOn: string | null;
  gain: number;
  gainBasisPoints: number | null;
  /** What the person expects at maturity: a reminder, never part of any total. */
  maturity: null | Readonly<{
    date: string | null;
    amount: number | null;
    gain: number | null;
    remaining: ReturnType<typeof timeUntil> | null;
  }>;
}>;

export function investmentSummary(input: {
  account: Pick<LedgerAccount, 'id' | 'maturesOn' | 'maturityMinor'>;
  valuations: readonly AccountValuation[];
  movements: readonly Movement[];
  accounts: ReadonlyMap<string, AccountRef>;
  asOf: string;
}): InvestmentSummary {
  const { account, movements, accounts, asOf } = input;
  const own = input.valuations.filter(valuation => valuation.account_id === account.id);
  const paid = contributedOn(account.id, movements, accounts, asOf);
  const { value, valuedOn } = investmentValue(own, date => paidOn(account.id, movements, accounts, date), asOf);
  const gain = value - paid;
  const date = account.maturesOn ?? null;
  const amount = account.maturityMinor ?? null;
  return {
    paid, value, valuedOn, gain, gainBasisPoints: basisPoints(gain, paid),
    maturity: date === null && amount === null ? null : {
      date, amount, gain: amount === null ? null : amount - paid, remaining: date === null ? null : timeUntil(asOf, date),
    },
  };
}

export function parseValuation(accountId: string, date: string, valueMinor: number): AccountValuation {
  parseAccountingDate(date);
  if (!accountId.trim() || !Number.isSafeInteger(valueMinor) || valueMinor < 0) throw new Error('Invalid valuation');
  return { account_id: accountId, date, value_minor: valueMinor };
}

export function parseMaturity(maturesOn: string | null, maturityMinor: number | null): { maturesOn: AccountingDate | null; maturityMinor: number | null } {
  if (maturityMinor !== null && (!Number.isSafeInteger(maturityMinor) || maturityMinor < 0)) throw new Error('Invalid maturity amount');
  return { maturesOn: maturesOn === null ? null : parseAccountingDate(maturesOn), maturityMinor };
}

/**
 * Value of an investment account day by day, from its balance on each day (`points`, chronological): each day is the latest
 * valuation up to then plus the deposits made after it. Days before the first valuation count at what was paid in.
 * `paid` gives the balance on a valuation day, which can fall before the first point.
 */
export function investmentValueSeries(
  valuations: readonly Pick<AccountValuation, 'date' | 'value_minor'>[],
  points: readonly { date: string; value: number }[],
  paid: (date: string) => number,
) {
  const sorted = [...valuations].sort((a, b) => a.date.localeCompare(b.date));
  const anchors = new Map<string, number>();
  const anchor = (date: string) => {
    if (!anchors.has(date)) anchors.set(date, paid(date));
    return anchors.get(date)!;
  };
  return points.map(point => {
    let latest: (typeof sorted)[number] | undefined;
    for (const valuation of sorted) {
      if (valuation.date > point.date) break;
      latest = valuation;
    }
    return { date: point.date, value: latest ? Math.max(0, latest.value_minor + point.value - anchor(latest.date)) : Math.max(0, point.value) };
  });
}

/**
 * Income received in a calendar year in the categories the person marked as returns (interest), as minor units per currency.
 * Only income counts: nothing is calculated, the person records the interest they actually receive.
 */
export function interestReceived(movements: readonly Movement[], categoryIds: ReadonlySet<string>, through: string) {
  const year = through.slice(0, 4);
  const totals = new Map<CurrencyCode, bigint>();
  for (const movement of movements) {
    if (movement.type !== 'income' || !movement.date.startsWith(`${year}-`) || movement.date > through) continue;
    // P8-04: dividends and coupons linked to a security count directly toward Interessi (no double-counting).
    if (movement.securityId != null) {
      totals.set(movement.amount.currency, (totals.get(movement.amount.currency) ?? 0n) + BigInt(movement.amount.minorUnits));
      continue;
    }
    // A split income counts only its parts in the interest categories (P7-02).
    for (const slice of categorySlices(movement)) {
      if (!slice.categoryId || !categoryIds.has(slice.categoryId)) continue;
      totals.set(movement.amount.currency, (totals.get(movement.amount.currency) ?? 0n) + BigInt(slice.minorUnits));
    }
  }
  return totals;
}

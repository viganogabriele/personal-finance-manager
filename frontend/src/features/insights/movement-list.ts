import type { Movement } from '../../domain/ledger/ledger.ts';
import type { CurrencyCode } from '../../domain/ledger/money.ts';
import { expenseOutcomes, shareProgress } from '../../domain/ledger/reimbursements.ts';
import type { Reimbursements } from '../../domain/ledger/reimbursements.ts';

/** Pure helpers of the Movimenti page: everything it shows is derived from the ledger snapshot, nothing is stored. */

export type RefundState = 'waiting' | 'partial' | 'returned';
export type RefundBadge = {
  state: RefundState;
  /** The only person involved, or null when several people repay the same expense. */
  personId: string | null;
  people: number;
  returned: bigint;
  pending: bigint;
  currency: CurrencyCode;
};

/** Per expense with promised shares: how much is still awaited and whether something has already arrived. */
export function refundBadges(movements: readonly Movement[], data: Reimbursements): Map<string, RefundBadge> {
  const outcomes = expenseOutcomes(movements, data);
  const badges = new Map<string, RefundBadge>();
  for (const movement of movements) {
    if (movement.type !== 'expense') continue;
    const outcome = outcomes.get(movement.id);
    const shares = data.shares.filter(share => share.expense_id === movement.id);
    if (!outcome || shares.length === 0 || outcome.returned + outcome.pending === 0n) continue;
    const peopleIds = [...new Set(shares.map(share => share.person_id))];
    badges.set(movement.id, {
      state: outcome.pending === 0n ? 'returned' : outcome.returned > 0n ? 'partial' : 'waiting',
      personId: peopleIds.length === 1 ? peopleIds[0] : null,
      people: peopleIds.length,
      returned: outcome.returned,
      pending: outcome.pending,
      currency: movement.amount.currency,
    });
  }
  return badges;
}

/** Per income that repays expenses: the payer and how many expenses it covers. */
export function refundDeposits(data: Reimbursements): Map<string, { personId: string; expenses: number; amount: bigint }> {
  const shares = new Map(data.shares.map(share => [share.id, share]));
  const deposits = new Map<string, { personId: string; expenseIds: Set<string>; amount: bigint }>();
  for (const receipt of data.receipts) {
    const share = shares.get(receipt.share_id);
    if (!share) continue;
    const deposit = deposits.get(receipt.payment_id) ?? { personId: share.person_id, expenseIds: new Set<string>(), amount: 0n };
    deposit.expenseIds.add(share.expense_id);
    deposit.amount += BigInt(receipt.minor_units);
    deposits.set(receipt.payment_id, deposit);
  }
  return new Map([...deposits].map(([id, { personId, expenseIds, amount }]) => [id, { personId, expenses: expenseIds.size, amount }]));
}

/** Movement id → people involved: those who owe a share of an expense, or who sent a repaying deposit. */
export function movementPeople(data: Reimbursements): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>();
  const add = (id: string, person: string) => result.set(id, (result.get(id) ?? new Set<string>()).add(person));
  const shares = new Map(data.shares.map(share => [share.id, share]));
  for (const share of data.shares) add(share.expense_id, share.person_id);
  for (const receipt of data.receipts) {
    const share = shares.get(receipt.share_id);
    if (share) add(receipt.payment_id, share.person_id);
  }
  return result;
}

export type DetailShare = { personId: string; promised: bigint; received: bigint; pending: bigint };

/** The shares of one expense, with what has already come back. */
export function expenseShares(expenseId: string, data: Reimbursements): DetailShare[] {
  return shareProgress(data).filter(share => share.expense_id === expenseId).map(share => ({
    personId: share.person_id,
    promised: BigInt(share.minor_units),
    received: BigInt(share.received),
    pending: BigInt(share.remaining),
  }));
}

export type FlowTotals = { currency: CurrencyCode; expense: bigint; income: bigint; refunds: bigint; count: number };

/**
 * Uscite = expenses as recorded; Rimborsi = the part of income deposits that repays expenses; Entrate = the rest of the income.
 * Entrate + Rimborsi therefore equals the sum of the income rows, and Uscite the sum of the expense rows.
 * `projected` says the rows are already reduced to the personal share (`ownShareMovements`): their income no longer
 * contains the repayments, so nothing is taken out a second time.
 */
export function movementTotals(movements: readonly Movement[], data: Reimbursements, currency: CurrencyCode, projected = false): FlowTotals {
  const repaid = new Map<string, bigint>();
  for (const receipt of projected ? [] : data.receipts) repaid.set(receipt.payment_id, (repaid.get(receipt.payment_id) ?? 0n) + BigInt(receipt.minor_units));
  const totals: FlowTotals = { currency, expense: 0n, income: 0n, refunds: 0n, count: 0 };
  for (const movement of movements) {
    if ((movement.type !== 'expense' && movement.type !== 'income') || movement.amount.currency !== currency) continue;
    const amount = BigInt(movement.amount.minorUnits);
    totals.count += 1;
    if (movement.type === 'expense') {
      totals.expense += amount;
      continue;
    }
    const part = repaid.get(movement.id) ?? 0n;
    const refund = part < amount ? part : amount;
    totals.refunds += refund;
    totals.income += amount - refund;
  }
  return totals;
}

export type DayBar = { date: string; expense: bigint };

const maxCalendarDays = 62;
const maxBars = 90;

function nextDay(date: string) {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

/**
 * One bar per day with the money spent. Short periods show every calendar day; long ones (year, all) only the days
 * that have movements, so the chart stays readable. At most the latest 90 bars.
 */
export function dayBars(movements: readonly Movement[], period: { from: string; to: string } | null, currency: CurrencyCode): DayBar[] {
  const spent = new Map<string, bigint>();
  const days = new Set<string>();
  for (const movement of movements) {
    if ((movement.type !== 'expense' && movement.type !== 'income') || movement.amount.currency !== currency) continue;
    days.add(movement.date);
    if (movement.type === 'expense') spent.set(movement.date, (spent.get(movement.date) ?? 0n) + BigInt(movement.amount.minorUnits));
  }
  const span = period ? (Date.parse(`${period.to}T00:00:00Z`) - Date.parse(`${period.from}T00:00:00Z`)) / 86_400_000 + 1 : Infinity;
  let dates: string[];
  if (period && span <= maxCalendarDays) {
    dates = [];
    for (let date = period.from; date <= period.to; date = nextDay(date)) dates.push(date);
  } else {
    dates = [...days].sort();
  }
  return dates.slice(-maxBars).map(date => ({ date, expense: spent.get(date) ?? 0n }));
}

/** Consecutive rows with the same date, newest day first (the input is already sorted). */
export function groupByDay<T extends { movement: Movement }>(entries: readonly T[]): { date: string; entries: T[] }[] {
  const groups: { date: string; entries: T[] }[] = [];
  for (const entry of entries) {
    const last = groups[groups.length - 1];
    if (last?.date === entry.movement.date) last.entries.push(entry);
    else groups.push({ date: entry.movement.date, entries: [entry] });
  }
  return groups;
}

/** Net money of a day per currency: income minus expense (transfers excluded). */
export function dayNet(movements: readonly Movement[]): Map<CurrencyCode, bigint> {
  const net = new Map<CurrencyCode, bigint>();
  for (const movement of movements) {
    if (movement.type !== 'expense' && movement.type !== 'income') continue;
    const { currency, minorUnits } = movement.amount;
    net.set(currency, (net.get(currency) ?? 0n) + BigInt(minorUnits) * (movement.type === 'expense' ? -1n : 1n));
  }
  return net;
}

export type FlowBar = { key: string; expense: bigint; income: bigint };
export type FlowBars = { unit: 'day' | 'month'; bars: FlowBar[] };

const maxMonthBars = 24;

function nextMonth(month: string) {
  const [year, value] = month.split('-').map(Number);
  return value === 12 ? `${String(year + 1).padStart(4, '0')}-01` : `${String(year).padStart(4, '0')}-${String(value + 1).padStart(2, '0')}`;
}

/**
 * Bars of the Movimenti summary. Up to two months: one bar per calendar day (key YYYY-MM-DD). Longer periods (a year,
 * a long range, everything): one bar per month (key YYYY-MM), every month of the period or, for "everything", from the
 * first to the last month with movements; at most the latest 24.
 */
export function flowBars(movements: readonly Movement[], period: { from: string; to: string } | null, currency: CurrencyCode): FlowBars {
  const span = period ? (Date.parse(`${period.to}T00:00:00Z`) - Date.parse(`${period.from}T00:00:00Z`)) / 86_400_000 + 1 : Infinity;
  const unit = period && span <= maxCalendarDays ? 'day' : 'month';
  const totals = new Map<string, FlowBar>();
  let first = '';
  let last = '';
  for (const movement of movements) {
    if ((movement.type !== 'expense' && movement.type !== 'income') || movement.amount.currency !== currency) continue;
    const key = unit === 'day' ? movement.date : movement.date.slice(0, 7);
    const bar = totals.get(key) ?? { key, expense: 0n, income: 0n };
    bar[movement.type] += BigInt(movement.amount.minorUnits);
    totals.set(key, bar);
    if (!first || key < first) first = key;
    if (key > last) last = key;
  }
  const keys: string[] = [];
  if (unit === 'day' && period) {
    for (let date = period.from; date <= period.to; date = nextDay(date)) keys.push(date);
  } else {
    const from = period ? period.from.slice(0, 7) : first;
    const to = period ? period.to.slice(0, 7) : last;
    if (from && to) {
      // Walk back from the end, so a very long range never builds more than the bars it shows.
      const all: string[] = [];
      for (let month = from; month <= to && all.length < 1200; month = nextMonth(month)) all.push(month);
      keys.push(...all.slice(-maxMonthBars));
    }
  }
  return { unit, bars: keys.map(key => totals.get(key) ?? { key, expense: 0n, income: 0n }) };
}

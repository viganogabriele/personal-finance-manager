import type { Movement } from '../../domain/ledger/ledger.ts';
import { currencyDecimals } from '../../domain/ledger/money.ts';
import type { CurrencyCode } from '../../domain/ledger/money.ts';

import { dailyFlow, totalsByCategory } from './summary.ts';
import type { Period } from './summary.ts';

/**
 * Pure helpers of the Analisi page: cumulative curves and the "Da sapere" observations. Everything is computed from
 * the movements (already reduced to "di tasca tua"), nothing is guessed or stored.
 */

/** Running total of a list of daily amounts. */
export function cumulative(values: readonly bigint[]): number[] {
  let total = 0n;
  return values.map(value => Number(total += value));
}

/** Daily cumulative expenses over a period, one value per day. */
export function periodCurve(movements: readonly Movement[], period: Period, currency: CurrencyCode): number[] {
  return cumulative(dailyFlow(movements, period, currency).map(day => day.expense));
}

/** Days in a period and the days already gone (today included): all of them for a past period, none for a future one. */
export function periodDays(period: Period, today: string) {
  const days = Math.round((Date.parse(`${period.to}T00:00:00Z`) - Date.parse(`${period.from}T00:00:00Z`)) / 86_400_000) + 1;
  if (today < period.from) return { days, elapsed: 0 };
  if (today > period.to) return { days, elapsed: days };
  return { days, elapsed: Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${period.from}T00:00:00Z`)) / 86_400_000) + 1 };
}

/** Relative change, or undefined when there is nothing to compare with. */
export function change(current: bigint, previous: bigint) {
  if (previous <= 0n) return undefined;
  return Number(current - previous) / Number(previous);
}

export type Note =
  | { kind: 'pace'; projected: bigint; previous: bigint; ratio: number }
  | { kind: 'up'; categoryId: string | null; current: bigint; previous: bigint; ratio: number }
  | { kind: 'down'; categoryId: string | null; current: bigint; previous: bigint; ratio: number }
  | { kind: 'new'; categoryId: string | null; current: bigint }
  | { kind: 'largest'; movementId: string; categoryId: string | null; amount: bigint; date: string; note?: string; /** Categories of a split expense (P7-02). */ categories?: number };

/**
 * Up to `limit` short observations about a period, most useful first:
 * - the pace of a period in progress (from its fifth day) against the whole previous period;
 * - the category that grew the most and the one that shrank the most against the previous period (`previous`, already
 *   cut to the same days when the period is in progress, so the comparison is fair), once a week of the period has gone;
 * - a category that had nothing in the previous period;
 * - the largest single expense.
 * Changes smaller than 5 % of the spending (or one unit of currency) are noise and are left out.
 */
export function periodNotes({ movements, period, previous, previousFull, comparisonThrough, currency, today, limit = 3 }: {
  movements: readonly Movement[];
  period: Period;
  /** The previous span to compare with (cut to the same days for a period in progress); none for "everything". */
  previous?: Period | null;
  /** The whole previous span, for the pace of a period in progress. */
  previousFull?: Period | null;
  /** Last comparable date when the previous period ran out of days. */
  comparisonThrough?: string;
  currency: CurrencyCode;
  today: string;
  limit?: number;
}): Note[] {
  const totals = (span: Period) => new Map(totalsByCategory(movements, span, currency, 'expense').map(row => [row.categoryId, row.amount.minorUnits]));
  const { days, elapsed } = periodDays(period, today);
  if (elapsed === 0) return [];
  const through = elapsed < days ? today : period.to;
  const now = totals({ from: period.from, to: through });
  const spent = [...now.values()].reduce((sum, value) => sum + value, 0n);
  if (spent === 0n) return [];
  const notes: Note[] = [];

  if (previousFull && elapsed >= 5 && elapsed < days) {
    const before = [...totals(previousFull).values()].reduce((sum, value) => sum + value, 0n);
    if (before > 0n) {
      const projected = (spent * BigInt(days)) / BigInt(elapsed);
      notes.push({ kind: 'pace', projected, previous: before, ratio: change(projected, before)! });
    }
  }

  // Category comparisons need a week of data on both sides: a day, or the first days of a period, are only noise.
  const last = previous && days >= 7 && elapsed >= 7 ? totals(previous) : undefined;
  // Nothing at all before (a new ledger): every category would be "new", so nothing is compared.
  if (last && [...last.values()].some(value => value > 0n)) {
    const comparable = comparisonThrough ? totals({ from: period.from, to: comparisonThrough }) : now;
    const comparableSpent = comparisonThrough ? [...comparable.values()].reduce((sum, value) => sum + value, 0n) : spent;
    const unit = 10n ** BigInt(currencyDecimals[currency]);
    const floor = comparableSpent / 20n > unit ? comparableSpent / 20n : unit;
    let up: Extract<Note, { kind: 'up' }> | undefined;
    let down: Extract<Note, { kind: 'down' }> | undefined;
    let fresh: Extract<Note, { kind: 'new' }> | undefined;
    for (const [categoryId, current] of comparable) {
      const before = last.get(categoryId) ?? 0n;
      const ratio = change(current, before);
      if (ratio !== undefined && ratio >= 0.2 && current - before >= floor && (!up || current - before > up.current - up.previous)) {
        up = { kind: 'up', categoryId, current, previous: before, ratio };
      }
      if (before === 0n && current >= floor && (!fresh || current > fresh.current)) fresh = { kind: 'new', categoryId, current };
    }
    for (const [categoryId, before] of last) {
      const current = comparable.get(categoryId) ?? 0n;
      const ratio = change(current, before);
      if (ratio !== undefined && ratio <= -0.2 && before - current >= floor && (!down || before - current > down.previous - down.current)) {
        down = { kind: 'down', categoryId, current, previous: before, ratio };
      }
    }
    if (up) notes.push(up);
    if (down) notes.push(down);
    if (fresh) notes.push(fresh);
  }

  let largest: Extract<Note, { kind: 'largest' }> | undefined;
  for (const movement of movements) {
    if (movement.type !== 'expense' || movement.amount.currency !== currency || movement.date < period.from || movement.date > through) continue;
    const amount = BigInt(movement.amount.minorUnits);
    if (!largest || amount > largest.amount) {
      largest = { kind: 'largest', movementId: movement.id, categoryId: movement.categoryId ?? null, amount, date: movement.date, note: movement.note,
        ...(movement.categoryParts && movement.categoryParts.length > 1 ? { categories: movement.categoryParts.length } : {}) };
    }
  }
  // The largest expense says nothing new when it is the whole of the "new" category just noted.
  const repeated = notes.some(note => note.kind === 'new' && largest && note.categoryId === largest.categoryId && note.current === largest.amount);
  if (largest && !repeated) notes.push(largest);
  return notes.slice(0, limit);
}

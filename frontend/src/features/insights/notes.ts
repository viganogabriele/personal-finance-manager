import type { Movement } from '../../domain/ledger/ledger.ts';
import type { CurrencyCode } from '../../domain/ledger/money.ts';

import { dailyFlow, monthPeriod, totalsByCategory } from './summary.ts';

/**
 * Pure helpers of the Analisi page: cumulative curves and the "Cosa abbiamo notato" comparisons. Everything is
 * computed from the movements (already reduced to "di tasca tua"), nothing is guessed or stored.
 */

/** Running total of a list of daily amounts. */
export function cumulative(values: readonly bigint[]): number[] {
  let total = 0n;
  return values.map(value => Number(total += value));
}

/** Daily cumulative expenses of a month, every day of the month. */
export function monthCurve(movements: readonly Movement[], month: string, currency: CurrencyCode): number[] {
  return cumulative(dailyFlow(movements, monthPeriod(month), currency).map(day => day.expense));
}

/** Days in a month and, for the month in progress, the days already gone (today included). */
export function monthDays(month: string, today: string) {
  const days = Number(monthPeriod(month).to.slice(8));
  const elapsed = month === today.slice(0, 7) ? Number(today.slice(8)) : month > today.slice(0, 7) ? 0 : days;
  return { days, elapsed };
}

/** Relative change, or undefined when there is nothing to compare with. */
export function change(current: bigint, previous: bigint) {
  if (previous <= 0n) return undefined;
  return Number(current - previous) / Number(previous);
}

export type Note =
  | { kind: 'up'; categoryId: string | null; current: bigint; previous: bigint; ratio: number }
  | { kind: 'down'; categoryId: string | null; current: bigint; average: bigint; ratio: number }
  | { kind: 'new'; categoryId: string | null; current: bigint }
  | { kind: 'refunds'; returned: bigint; pending: bigint }
  | { kind: 'largest'; movementId: string; categoryId: string | null; amount: bigint; date: string; note?: string }
  | { kind: 'pace'; projected: bigint; previous: bigint; ratio: number }
  | { kind: 'average'; perDay: bigint };

const shift = (month: string, delta: number) => {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + delta);
  return date.toISOString().slice(0, 7);
};

/**
 * Up to `limit` short observations about a month, most telling first:
 * the category that grew the most against last month, the one well below its three-month average (finished months), a category spent
 * for the first time in four months, refunds, the largest expense, the pace of the month in progress, the daily average.
 */
export function analysisNotes({ movements, month, currency, today, refunds, limit = 4 }: {
  movements: readonly Movement[];
  month: string;
  currency: CurrencyCode;
  today: string;
  refunds?: { returned: bigint; pending: bigint };
  limit?: number;
}): Note[] {
  const totals = (target: string) => new Map(totalsByCategory(movements, monthPeriod(target), currency, 'expense')
    .map(row => [row.categoryId, row.amount.minorUnits]));
  const now = totals(month);
  const last = totals(shift(month, -1));
  const before = [totals(shift(month, -2)), totals(shift(month, -3))];
  const spent = [...now.values()].reduce((sum, value) => sum + value, 0n);
  const lastTotal = [...last.values()].reduce((sum, value) => sum + value, 0n);
  // Changes smaller than 5 % of the month (or 1 unit of currency) are noise.
  const floor = spent / 20n > 100n ? spent / 20n : 100n;
  const notes: Note[] = [];

  let up: Extract<Note, { kind: 'up' }> | undefined;
  let down: Extract<Note, { kind: 'down' }> | undefined;
  let fresh: Extract<Note, { kind: 'new' }> | undefined;
  for (const [categoryId, current] of now) {
    const previous = last.get(categoryId) ?? 0n;
    const ratio = change(current, previous);
    if (ratio !== undefined && ratio >= 0.2 && current - previous >= floor && (!up || current - previous > up.current - up.previous)) {
      up = { kind: 'up', categoryId, current, previous, ratio };
    }
    const history = [previous, ...before.map(map => map.get(categoryId) ?? 0n)];
    if (history.every(value => value === 0n) && current >= floor && (!fresh || current > fresh.current)) fresh = { kind: 'new', categoryId, current };
  }
  const { days, elapsed } = monthDays(month, today);
  // A month in progress cannot be "below the average" yet: that comparison waits for the month to end.
  const finished = elapsed >= days;
  for (const [categoryId] of finished ? new Map([...last, ...before[0], ...before[1]]) : []) {
    const current = now.get(categoryId) ?? 0n;
    const history = [last.get(categoryId) ?? 0n, ...before.map(map => map.get(categoryId) ?? 0n)];
    const average = history.reduce((sum, value) => sum + value, 0n) / 3n;
    const ratio = change(current, average);
    if (ratio !== undefined && ratio <= -0.15 && average - current >= floor && (!down || average - current > down.average - down.current)) {
      down = { kind: 'down', categoryId, current, average, ratio };
    }
  }
  if (up) notes.push(up);
  if (down) notes.push(down);
  if (fresh) notes.push(fresh);
  if (refunds && refunds.returned + refunds.pending > 0n) notes.push({ kind: 'refunds', ...refunds });

  const period = monthPeriod(month);
  let largest: Extract<Note, { kind: 'largest' }> | undefined;
  for (const movement of movements) {
    if (movement.type !== 'expense' || movement.amount.currency !== currency || movement.date < period.from || movement.date > period.to) continue;
    const amount = BigInt(movement.amount.minorUnits);
    if (!largest || amount > largest.amount) {
      largest = { kind: 'largest', movementId: movement.id, categoryId: movement.categoryId ?? null, amount, date: movement.date, note: movement.note };
    }
  }
  if (largest) notes.push(largest);

  // Like the chart, the pace waits for the fifth day: before that it is noise.
  if (elapsed >= 5 && elapsed < days && spent > 0n && lastTotal > 0n) {
    const projected = (spent * BigInt(days)) / BigInt(elapsed);
    notes.push({ kind: 'pace', projected, previous: lastTotal, ratio: change(projected, lastTotal)! });
  }
  if (elapsed > 0 && spent > 0n) notes.push({ kind: 'average', perDay: (spent + BigInt(Math.floor(elapsed / 2))) / BigInt(elapsed) });
  return notes.slice(0, limit);
}

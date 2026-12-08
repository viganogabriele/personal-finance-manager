import type { Movement } from '../../domain/ledger/ledger.ts';
import type { CurrencyCode } from '../../domain/ledger/money.ts';
import { budgetsForMonth, budgetStatus, cashFlow } from '../../domain/ledger/planning.ts';
import type { Budget } from '../../domain/ledger/planning.ts';
import { ownShareMovements, refundTotals, refundTotalsByCategory } from '../../domain/ledger/reimbursements.ts';
import type { Reimbursements } from '../../domain/ledger/reimbursements.ts';
import { shiftDay } from '../../ui/format.ts';
import { previousPeriod, resolvePeriod, shiftSelection } from '../period/period.ts';
import type { PeriodSelection } from '../period/period.ts';

import { periodCurve, periodDays, periodNotes } from './notes.ts';
import type { Note } from './notes.ts';
import { flowTotals, totalsByCategory } from './summary.ts';
import type { Flow, Period } from './summary.ts';

/**
 * Everything the Analisi page shows for one period and one currency, computed in one place (pure, tested in Node):
 * 1. the answer — income, spending ("di tasca tua": what is really yours after refunds) and what is left, with the
 *    same figures for the previous period;
 * 2. one chart — cumulative spending against the previous period for short periods, income and spending per month
 *    (or per year) for long ones, nothing for a single day;
 * 3. where the money goes — categories with their share;
 * 4. at most three observations.
 */

export type ChartBucket = { key: string; income: bigint; expense: bigint };
export type AnalysisChart =
  | { kind: 'cumulative'; period: Period; days: number; elapsed: number; current: number[]; previous: number[] }
  | { kind: 'buckets'; unit: 'month' | 'year'; buckets: ChartBucket[] };
export type CategoryShare = { categoryId: string | null; amount: bigint; share: number; count: number };

/** Ranges longer than this are drawn per month: a daily line over half a year says nothing. */
const longRangeDays = 92;
/** "Tutto" spanning more months than this is drawn per year. */
const maxMonthBars = 24;

function monthsBetween(from: string, to: string) {
  const months: string[] = [];
  const date = new Date(`${from.slice(0, 7)}-01T00:00:00Z`);
  const end = Date.parse(`${to.slice(0, 7)}-01T00:00:00Z`);
  while (date.getTime() <= end) {
    months.push(date.toISOString().slice(0, 7));
    date.setUTCMonth(date.getUTCMonth() + 1);
  }
  return months;
}

function buckets(personal: readonly Movement[], income: readonly Movement[], span: Period, currency: CurrencyCode, unit: 'month' | 'year'): ChartBucket[] {
  const keys = unit === 'month' ? monthsBetween(span.from, span.to)
    : Array.from({ length: Number(span.to.slice(0, 4)) - Number(span.from.slice(0, 4)) + 1 },
      (_, index) => String(Number(span.from.slice(0, 4)) + index).padStart(4, '0'));
  const map = new Map(keys.map(key => [key, { key, income: 0n, expense: 0n }]));
  const length = unit === 'month' ? 7 : 4;
  const add = (movement: Movement, kind: Flow) => {
    if (movement.type !== kind || movement.amount.currency !== currency || movement.date < span.from || movement.date > span.to) return;
    const bucket = map.get(movement.date.slice(0, length));
    if (bucket) bucket[kind] += BigInt(movement.amount.minorUnits);
  };
  for (const movement of personal) add(movement, 'expense');
  for (const movement of income) add(movement, 'income');
  return keys.map(key => map.get(key)!);
}

export function analysisModel({ movements, reimbursements, currency, selection, today }: {
  movements: readonly Movement[];
  reimbursements: Reimbursements;
  currency: CurrencyCode;
  selection: PeriodSelection;
  today: string;
}) {
  const personal = ownShareMovements(movements, reimbursements);
  const income = personal.filter(movement => movement.type === 'income');
  const period = resolvePeriod(selection);

  let first = today;
  let last = today;
  if (!period) {
    for (const movement of movements) {
      if ((movement.type !== 'income' && movement.type !== 'expense') || movement.amount.currency !== currency) continue;
      if (movement.date < first) first = movement.date;
      if (movement.date > last) last = movement.date;
    }
  }
  const span: Period = period ?? { from: first, to: last };
  const { days, elapsed } = periodDays(span, today);

  // Compare the same number of elapsed days when the selection includes today.
  const previousFull = selection.mode === 'range' ? previousPeriod(selection, today)
    : selection.mode === 'all' ? null : resolvePeriod(shiftSelection(selection, -1));
  const matchingDays = previousFull && elapsed > 0 && today <= span.to
    ? Math.min(elapsed, periodDays(previousFull, today).days) : undefined;
  const previous = previousFull && matchingDays !== undefined
    ? { from: previousFull.from, to: shiftDay(previousFull.from, matchingDays - 1) } : previousFull;
  const limitedComparisonDays = matchingDays !== undefined && matchingDays < elapsed ? matchingDays : undefined;
  const comparisonThrough = limitedComparisonDays === undefined ? undefined : shiftDay(span.from, limitedComparisonDays - 1);
  const refunds = refundTotals(movements, reimbursements, period, currency);
  const earned = flowTotals(income, period, currency).income.minorUnits;
  const spent = refunds.own;
  const actual = period && elapsed < days
    ? flowTotals(personal, { from: span.from, to: today }, currency)
    : undefined;
  const comparison = comparisonThrough
    ? flowTotals(personal, { from: span.from, to: comparisonThrough }, currency) : actual;
  const compared = comparison ? { spent: comparison.expense.minorUnits, earned: comparison.income.minorUnits } : { spent, earned };
  const before = previous && elapsed > 0 ? {
    spent: flowTotals(personal, previous, currency).expense.minorUnits,
    earned: flowTotals(income, previous, currency).income.minorUnits,
  } : undefined;

  let chart: AnalysisChart | null = null;
  if (selection.mode === 'year' || selection.mode === 'all' || (selection.mode === 'range' && days > longRangeDays)) {
    const monthCount = (Number(span.to.slice(0, 4)) - Number(span.from.slice(0, 4))) * 12
      + Number(span.to.slice(5, 7)) - Number(span.from.slice(5, 7)) + 1;
    const unit = selection.mode !== 'year' && monthCount > maxMonthBars ? 'year' : 'month';
    chart = { kind: 'buckets', unit, buckets: buckets(personal, income, span, currency, unit) };
  } else if (selection.mode !== 'day') {
    chart = {
      kind: 'cumulative', period: span, days, elapsed,
      current: elapsed > 0 ? periodCurve(personal, { from: span.from, to: elapsed < days ? today : span.to }, currency) : [],
      previous: previousFull ? periodCurve(personal, previousFull, currency) : [],
    };
  }

  const expenseRows = refundTotalsByCategory(movements, reimbursements, period, currency).filter(row => row.own > 0n)
    .sort((a, b) => (a.own === b.own ? 0 : a.own > b.own ? -1 : 1));
  const categories: Record<Flow, CategoryShare[]> = {
    expense: expenseRows.map(row => ({ categoryId: row.categoryId, amount: row.own, count: row.count, share: spent ? Number(row.own) / Number(spent) : 0 })),
    income: totalsByCategory(income, span, currency, 'income').map(row => ({ categoryId: row.categoryId, amount: row.amount.minorUnits, count: row.count, share: row.share })),
  };

  const notes: Note[] = periodNotes({ movements: personal, period: span, previous, previousFull, comparisonThrough, currency, today });

  return {
    period: span, previous, spent, earned, saved: earned - spent, refunds, compared, before, limitedComparisonDays,
    actualSpent: actual?.expense.minorUnits ?? spent, chart, categories, notes, personal,
  };
}

export type AnalysisModel = ReturnType<typeof analysisModel>;

/**
 * Budgets are monthly: the limits in force in `month` for `currency` and what has been spent against them
 * ("di tasca tua"). The overall limit, when there is one, is the headline; otherwise the category limits add up.
 */
export function monthBudgets({ budgets, personal, month, currency, name }: {
  budgets: readonly Budget[];
  personal: readonly Movement[];
  month: string;
  currency: CurrencyCode;
  /** Category name, to sort the limits alphabetically after "Tutte le spese". */
  name: (id: string) => string;
}) {
  const flows = cashFlow(personal, month);
  const statuses = budgetsForMonth(budgets, month).filter(budget => budget.currency === currency)
    .sort((a, b) => (a.category_id === null ? -1 : b.category_id === null ? 1 : name(a.category_id).localeCompare(name(b.category_id))))
    .map(budget => ({ budget, ...budgetStatus(budget, flows) }));
  const overall = statuses.find(item => item.budget.category_id === null);
  const counted = overall ? [overall] : statuses;
  const limit = counted.reduce((sum, item) => sum + BigInt(item.budget.limit_minor), 0n);
  const spent = counted.reduce((sum, item) => sum + item.spent.minorUnits, 0n);
  return { statuses, overall, limit, spent };
}

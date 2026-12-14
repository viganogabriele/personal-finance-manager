import type { AccountingDate } from '../../domain/ledger/accounting-date.ts';
import { categorySlices } from '../../domain/ledger/category-parts.ts';
import { calendarOccurrences, dayOffset, futureLedgerChanges, projectBalance } from '../../domain/ledger/forecast.ts';
import type { OccurrenceException, Recurrence } from '../../domain/ledger/forecast.ts';
import { isInvestmentAccount } from '../../domain/ledger/investments.ts';
import { calculateBalances } from '../../domain/ledger/ledger.ts';
import type { LedgerAccount, Movement } from '../../domain/ledger/ledger.ts';
import type { CurrencyCode } from '../../domain/ledger/money.ts';
import { budgetsForMonth, budgetStatus, cashFlow } from '../../domain/ledger/planning.ts';
import type { Budget } from '../../domain/ledger/planning.ts';
import { ownShareMovements, shareProgress } from '../../domain/ledger/reimbursements.ts';
import type { Reimbursements } from '../../domain/ledger/reimbursements.ts';
import { upcomingOccurrences } from '../commitments/upcoming.ts';

/**
 * P7-05 · "La tua settimana" and the alerts. Pure rules on the archive: nothing is stored here, the device remembers
 * which alerts it already sent (one per type and thing, see `Alert.key`). Every threshold is written once, below.
 */
export const alertThresholds = {
  /** Budget used: a warning at 80 %, an alert at 100 %. */
  budgetWarning: 0.8,
  budgetExceeded: 1,
  /** An expense is unusual above three times the typical (median) expense of its category… */
  unusualFactor: 3,
  /** …over the previous 90 days, with at least 3 expenses to compare with. */
  unusualHistoryDays: 90,
  unusualMinSamples: 3,
  /** Days ahead in which a balance going below zero is announced. */
  lowBalanceDays: 7,
  /** A refund still awaited after this many days. */
  refundWaitingDays: 30,
  /** Weeks of history for the "usual" week. */
  averageWeeks: 8,
} as const;

export const alertTypes = ['budget', 'unusual', 'low_balance', 'refund_waiting', 'weekly_summary'] as const;
export type AlertType = (typeof alertTypes)[number];

export type Alert =
  | { type: 'budget'; key: string; budgetId: string; categoryId: string | null; currency: CurrencyCode; spent: bigint; limit: bigint; level: 80 | 100 }
  | { type: 'unusual'; key: string; movementId: string; categoryId: string | null; currency: CurrencyCode; amount: bigint; typical: bigint; date: AccountingDate }
  | { type: 'low_balance'; key: string; accountId: string; currency: CurrencyCode; min: bigint; date: AccountingDate }
  | { type: 'refund_waiting'; key: string; shareId: string; personId: string; expenseId: string; currency: CurrencyCode; remaining: bigint; since: AccountingDate };

export type WeeklyInput = {
  accounts: readonly LedgerAccount[];
  movements: readonly Movement[];
  reimbursements: Reimbursements;
  budgets: readonly Budget[];
  recurrences: readonly Recurrence[];
  occurrenceExceptions: readonly OccurrenceException[];
  today: AccountingDate;
  /** The currency of the headline figures (Valuta principale). Alerts cover every currency. */
  currency: CurrencyCode;
};

function median(values: readonly bigint[]) {
  const sorted = [...values].sort((a, b) => (a === b ? 0 : a < b ? -1 : 1));
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2n;
}

/** Expenses at their "di tasca tua" amount of one currency in [from, to], spread on their categories. */
function categoryTotals(personal: readonly Movement[], currency: CurrencyCode, from: string, to: string) {
  const totals = new Map<string | null, bigint>();
  for (const movement of personal) {
    if (movement.type !== 'expense' || movement.amount.currency !== currency || movement.date < from || movement.date > to) continue;
    for (const slice of categorySlices(movement)) totals.set(slice.categoryId, (totals.get(slice.categoryId) ?? 0n) + BigInt(slice.minorUnits));
  }
  return totals;
}

function sum(values: Iterable<bigint>) {
  let total = 0n;
  for (const value of values) total += value;
  return total;
}

/** The Monday of the week of `date`: the card closed in a week comes back the next one. */
export function weekStart(date: AccountingDate): AccountingDate {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return dayOffset(date, -((day + 6) % 7));
}

/** The next Sunday (today if it is Sunday): the day of the weekly summary. */
export function nextSunday(date: AccountingDate): AccountingDate {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return dayOffset(date, (7 - day) % 7);
}

/** Every alert true today, at most one per type and thing (the key). */
export function currentAlerts(input: WeeklyInput): Alert[] {
  const { today } = input;
  const alerts: Alert[] = [];
  const personal = ownShareMovements(input.movements, input.reimbursements);

  // Budgets of this month, di tasca tua: only the highest level reached.
  const month = today.slice(0, 7);
  const flows = cashFlow(personal, month);
  for (const budget of budgetsForMonth(input.budgets, month)) {
    const { spent } = budgetStatus(budget, flows);
    const limit = BigInt(budget.limit_minor);
    const ratio = Number(spent.minorUnits) / budget.limit_minor;
    const level = ratio >= alertThresholds.budgetExceeded ? 100 : ratio >= alertThresholds.budgetWarning ? 80 : null;
    if (level) alerts.push({ type: 'budget', key: `budget:${budget.id}:${month}:${level}`, budgetId: budget.id, categoryId: budget.category_id,
      currency: budget.currency, spent: spent.minorUnits, limit, level });
  }

  // Unusual expenses of the last 7 days, part by part for a split, on "di tasca tua" like the rest of the card (a shared
  // 120 € dinner of which 30 € are yours is not unusual). The history is grouped once by currency and category.
  const recentFrom = dayOffset(today, -6);
  const earliest = dayOffset(recentFrom, -alertThresholds.unusualHistoryDays);
  const history = new Map<string, { id: string; date: string; amount: bigint }[]>();
  for (const movement of personal) {
    if (movement.type !== 'expense' || movement.date < earliest || movement.date > today) continue;
    for (const slice of categorySlices(movement)) {
      const key = JSON.stringify([movement.amount.currency, slice.categoryId]);
      const list = history.get(key) ?? [];
      list.push({ id: movement.id, date: movement.date, amount: BigInt(slice.minorUnits) });
      history.set(key, list);
    }
  }
  for (const movement of personal) {
    if (movement.type !== 'expense' || movement.date < recentFrom || movement.date > today) continue;
    const historyFrom = dayOffset(movement.date, -alertThresholds.unusualHistoryDays);
    for (const slice of categorySlices(movement)) {
      const samples = (history.get(JSON.stringify([movement.amount.currency, slice.categoryId])) ?? [])
        .filter(item => item.id !== movement.id && item.date >= historyFrom && item.date <= movement.date).map(item => item.amount);
      if (samples.length < alertThresholds.unusualMinSamples) continue;
      const typical = median(samples);
      if (typical > 0n && BigInt(slice.minorUnits) > typical * BigInt(alertThresholds.unusualFactor)) {
        alerts.push({ type: 'unusual', key: `unusual:${movement.id}:${slice.categoryId ?? ''}`, movementId: movement.id, categoryId: slice.categoryId,
          currency: movement.amount.currency, amount: BigInt(slice.minorUnits), typical, date: movement.date });
      }
    }
  }

  // A cash account that goes below zero in the next days (it is not below zero today).
  const through = dayOffset(today, alertThresholds.lowBalanceDays - 1);
  const cash = input.accounts.filter(account => !account.archived && account.type === 'asset' && !isInvestmentAccount(account));
  if (cash.length) {
    const refs = new Map(input.accounts.map(account => [account.id, account]));
    const opening = calculateBalances(input.accounts, input.movements.filter(movement => movement.date <= today));
    // Movements through today are in the opening balance; payments still due today are projected, as in the forecast.
    const occurrences = calendarOccurrences(input.recurrences, input.occurrenceExceptions, today, through);
    for (const account of cash) {
      const initial = opening.get(account.id)!;
      if (initial.minorUnits < 0) continue;
      const registered = futureLedgerChanges(refs, account.id, input.movements, today).filter(change => change.date <= through);
      const projection = projectBalance(account.id, initial, occurrences, today, through, undefined, registered);
      if (projection.min.minorUnits < 0) {
        alerts.push({ type: 'low_balance', key: `low_balance:${account.id}`, accountId: account.id, currency: account.currency,
          min: BigInt(projection.min.minorUnits), date: projection.minDate });
      }
    }
  }

  // Refunds still awaited a month after the expense.
  const expenses = new Map(input.movements.map(movement => [movement.id, movement]));
  const waitingSince = dayOffset(today, -alertThresholds.refundWaitingDays);
  for (const share of shareProgress(input.reimbursements)) {
    const expense = expenses.get(share.expense_id);
    if (share.remaining <= 0 || expense?.type !== 'expense' || expense.date >= waitingSince) continue;
    alerts.push({ type: 'refund_waiting', key: `refund_waiting:${share.id}`, shareId: share.id, personId: share.person_id, expenseId: expense.id,
      currency: expense.amount.currency, remaining: BigInt(share.remaining), since: expense.date });
  }
  return alerts;
}

/** "La tua settimana": the last 7 days against the usual week, the category that grew most, and what is coming. */
export function weeklySummary(input: WeeklyInput) {
  const { today, currency } = input;
  const personal = ownShareMovements(input.movements, input.reimbursements);
  const from = dayOffset(today, -6);
  const historyTo = dayOffset(today, -7);
  const historyFrom = dayOffset(today, -7 * (alertThresholds.averageWeeks + 1) + 1);
  const week = categoryTotals(personal, currency, from, today);
  const history = categoryTotals(personal, currency, historyFrom, historyTo);
  // The usual week counts only the weeks since the first expense: two weeks of data are not divided by eight.
  const first = personal.reduce<string | undefined>((min, movement) => (movement.type === 'expense' && movement.amount.currency === currency
    && (!min || movement.date < min) ? movement.date : min), undefined);
  const start = first && first > historyFrom ? first : historyFrom;
  const available = first && start <= historyTo
    ? Math.min(alertThresholds.averageWeeks, Math.floor((Date.parse(`${historyTo}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / (7 * 86_400_000)) + 1) : 0;
  const weeks = BigInt(Math.max(1, available));
  const spent = sum(week.values());
  const average = available ? sum(history.values()) / weeks : 0n;

  // The category that grew the most against its usual week; changes under a whole unit, or a fifth of its usual, are noise.
  let grown: { categoryId: string | null; current: bigint; usual: bigint } | undefined;
  for (const [categoryId, current] of week) {
    const usual = (history.get(categoryId) ?? 0n) / weeks;
    const increase = current - usual;
    if (increase <= 0n || increase * 5n < usual || increase < 100n) continue;
    if (!grown || increase > grown.current - grown.usual) grown = { categoryId, current, usual };
  }

  const alerts = currentAlerts(input);
  const upcoming = upcomingOccurrences(input, today, alertThresholds.lowBalanceDays);
  return {
    from, to: today, spent, average, change: average > 0n ? Number(spent - average) / Number(average) : undefined,
    grown, upcoming, alerts,
    budgets: alerts.filter((alert): alert is Extract<Alert, { type: 'budget' }> => alert.type === 'budget'),
    refunds: alerts.filter((alert): alert is Extract<Alert, { type: 'refund_waiting' }> => alert.type === 'refund_waiting'),
  };
}

export type WeeklySummary = ReturnType<typeof weeklySummary>;

const urgency = (alert: Alert) => (alert.type === 'low_balance' ? 0 : alert.type === 'budget' ? (alert.level === 100 ? 1 : 3)
  : alert.type === 'unusual' ? 2 : 4);

/** Alerts not yet sent from this device, most urgent first (a balance going below zero before a refund). */
export function newAlerts(alerts: readonly Alert[], sent: ReadonlySet<string>, enabled: (type: AlertType) => boolean) {
  return alerts.filter(alert => enabled(alert.type) && !sent.has(alert.key)).sort((a, b) => urgency(a) - urgency(b));
}

/** The keys to remember after sending `notified`: a 100 % budget also closes its 80 % one for the month. */
export function sentKeys(notified: readonly Alert[]) {
  return notified.flatMap(alert => (alert.type === 'budget' && alert.level === 100 ? [alert.key, alert.key.replace(/:100$/, ':80')] : [alert.key]));
}

/**
 * The sent keys still worth remembering: the alerts that are still true (whatever their switch) and this month's
 * budgets. A key forgotten when its alert stops being true lets a new episode notify again (an account that goes back
 * below zero next month), and the list never grows without end.
 */
export function keysToKeep(sent: readonly string[], alerts: readonly Alert[], today: AccountingDate) {
  const active = new Set(alerts.map(alert => alert.key));
  const month = today.slice(0, 7);
  return sent.filter(key => active.has(key) || (key.startsWith('budget:') && key.split(':').at(-2) === month));
}

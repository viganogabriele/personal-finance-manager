import { parseAccountingDate } from './accounting-date.ts';
import type { AccountingDate } from './accounting-date.ts';
import { calendarOccurrences, dayOffset, futureLedgerChanges, projectBalance } from './forecast.ts';
import type { OccurrenceException, Recurrence } from './forecast.ts';
import { calculateBalances } from './ledger.ts';
import type { AccountRef, LedgerAccount, Movement } from './ledger.ts';

/**
 * P2-03 · Scenari della previsione. A scenario is a named set of "what ifs" on one account: hypothetical expenses or
 * incomes (once or every month) and subscriptions taken away. It is saved in the archive (backup and sync) but it never
 * touches the ledger: it only changes the projection.
 */

export type ScenarioItem = {
  id: string;
  kind: 'expense' | 'income';
  name: string;
  date: AccountingDate;
  amountMinor: number;
  repeat: 'once' | 'monthly';
};

export type ForecastScenario = {
  id: string;
  name: string;
  accountId: string;
  items: ScenarioItem[];
  /** Recurrences (subscriptions) left out of this scenario. */
  removed: string[];
};

export const horizons = ['30d', '3m', '6m', '12m'] as const;
export type Horizon = (typeof horizons)[number];

/** The last day of the forecast: 30 days, or 3, 6, 12 months from today (the day before the same date). */
export function horizonEnd(from: AccountingDate, horizon: Horizon): AccountingDate {
  if (horizon === '30d') return dayOffset(from, 29);
  const months = horizon === '3m' ? 3 : horizon === '6m' ? 6 : 12;
  const date = new Date(`${from}T00:00:00Z`);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  // The day before the same date; when that date does not exist (31 Jan + 3 months), the last day of the month.
  if (day > last) {
    date.setUTCDate(last);
    return parseAccountingDate(date.toISOString().slice(0, 10));
  }
  date.setUTCDate(day);
  return dayOffset(parseAccountingDate(date.toISOString().slice(0, 10)), -1);
}

/** The dates of an item inside [from, through]: once, or every month on the same day (the last day in shorter months). */
export function itemDates(item: Pick<ScenarioItem, 'date' | 'repeat'>, from: AccountingDate, through: AccountingDate) {
  const dates: AccountingDate[] = [];
  if (item.repeat === 'once') {
    if (item.date >= from && item.date <= through) dates.push(item.date);
    return dates;
  }
  const day = Number(item.date.slice(8, 10));
  for (let month = new Date(`${item.date.slice(0, 7)}-01T00:00:00Z`); month.toISOString().slice(0, 7) <= through.slice(0, 7);
    month.setUTCMonth(month.getUTCMonth() + 1)) {
    const last = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
    const date = parseAccountingDate(`${month.toISOString().slice(0, 7)}-${String(Math.min(day, last)).padStart(2, '0')}`);
    if (date >= from && date <= through && date >= item.date) dates.push(date);
  }
  return dates;
}

export function validateScenario(scenario: ForecastScenario, accounts: ReadonlyMap<string, AccountRef>) {
  if (!scenario.id.trim() || !scenario.name.trim() || scenario.name.length > 80 || !accounts.has(scenario.accountId)) throw new Error('Invalid scenario');
  if (!Array.isArray(scenario.items) || !Array.isArray(scenario.removed) || scenario.items.length > 50) throw new Error('Invalid scenario');
  const ids = new Set<string>();
  for (const item of scenario.items) {
    if (!item || typeof item.id !== 'string' || !item.id.trim() || item.id.length > 160 || ids.has(item.id) || (item.kind !== 'expense' && item.kind !== 'income')
      || typeof item.name !== 'string' || item.name.length > 80 || (item.repeat !== 'once' && item.repeat !== 'monthly')
      || !Number.isSafeInteger(item.amountMinor) || item.amountMinor <= 0) throw new Error('Invalid scenario');
    parseAccountingDate(item.date);
    ids.add(item.id);
  }
  if (scenario.removed.length > 200 || new Set(scenario.removed).size !== scenario.removed.length
    || scenario.removed.some(id => typeof id !== 'string' || !id || id.length > 160)) throw new Error('Invalid scenario');
  // Only the known fields are kept: restored or synced data cannot smuggle anything else in.
  return {
    id: scenario.id, name: scenario.name.trim(), accountId: scenario.accountId, removed: [...scenario.removed],
    items: scenario.items.map(item => ({ id: item.id, kind: item.kind, name: item.name.trim(), date: item.date, amountMinor: item.amountMinor, repeat: item.repeat })),
  };
}

export type ProjectionInput = {
  account: LedgerAccount;
  accounts: readonly LedgerAccount[];
  movements: readonly Movement[];
  recurrences: readonly Recurrence[];
  exceptions: readonly OccurrenceException[];
  from: AccountingDate;
  through: AccountingDate;
  labels?: { transfer: string; movement: string };
};

/**
 * The account's projected balance with a scenario (or none): registered movements through `from` are the opening
 * balance, later ones and the calendar's pending occurrences change it, the scenario adds its items and leaves out the
 * subscriptions it removed. The ledger is never written.
 */
export function projectScenario(input: ProjectionInput, scenario?: Pick<ForecastScenario, 'items' | 'removed'>, extra: ScenarioItem[] = []) {
  const { account, from, through } = input;
  const refs = new Map(input.accounts.map(item => [item.id, item]));
  const opening = calculateBalances(input.accounts, input.movements.filter(movement => movement.date <= from)).get(account.id)!;
  const removed = new Set(scenario?.removed ?? []);
  const rules = input.recurrences.filter(rule => rule.account_id === account.id && !removed.has(rule.id));
  const occurrences = calendarOccurrences(rules, input.exceptions, from, through);
  const registered = futureLedgerChanges(refs, account.id, input.movements, from, input.labels).filter(change => change.date <= through);
  for (const item of [...(scenario?.items ?? []), ...extra]) {
    for (const date of itemDates(item, from, through)) {
      registered.push({ id: `scenario:${item.id}:${date}`, date, label: item.name, delta: item.kind === 'expense' ? -item.amountMinor : item.amountMinor,
        estimated: true, registered: false });
    }
  }
  return { opening, ...projectBalance(account.id, opening, occurrences, from, through, undefined, registered) };
}

/**
 * "Posso permettermi X il giorno Y?": the projection with one more expense; yes when the balance never goes below
 * zero, with the lowest point and its day.
 */
export function canAfford(input: ProjectionInput, scenario: Pick<ForecastScenario, 'items' | 'removed'> | undefined, amountMinor: number, date: AccountingDate) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || date < input.from || date > input.through) throw new Error('Invalid question');
  const projection = projectScenario(input, scenario, [{ id: 'question', kind: 'expense', name: '', date, amountMinor, repeat: 'once' }]);
  // Only from the day of the expense on: a low point before it says nothing about whether it fits.
  let min = projection.days.find(day => day.date >= date)!;
  for (const day of projection.days) if (day.date >= date && day.closing.minorUnits < min.closing.minorUnits) min = day;
  return { yes: min.closing.minorUnits >= 0, min: min.closing, minDate: min.date };
}

import { parseAccountingDate } from './accounting-date.ts';
import type { AccountingDate } from './accounting-date.ts';
import { getMovementPostings } from './ledger.ts';
import type { AccountRef, LedgerAccount, Movement } from './ledger.ts';
import { moneyFromMinorUnits } from './money.ts';
import type { Money } from './money.ts';

export type Recurrence = {
  id: string;
  account_id: string;
  name: string;
  kind: 'expense' | 'income';
  frequency: 'once' | 'monthly';
  starts_on: AccountingDate;
  amount_minor: number;
  estimated: 0 | 1;
  subscription_months?: 1 | 12 | null;
  ends_before?: AccountingDate | null;
  recurrence_ends_before?: AccountingDate | null;
  /** Repeat interval of a rule that is not a subscription; frequency stays 'monthly' for stored rules. Null means every month. */
  cadence?: Cadence | null;
};

export type Cadence = 'weekly' | 'quarterly' | 'yearly';
export const cadences: readonly Cadence[] = ['weekly', 'quarterly', 'yearly'];

/** Months between two charges of a monthly-based rule. */
function monthStep(rule: Recurrence) {
  return rule.cadence === 'quarterly' ? 3 : rule.cadence === 'yearly' ? 12 : 1;
}

function monthIndex(date: string) {
  return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
}

/** True when the rule charges on this exact date (before any end date or exception). */
export function isScheduledDate(rule: Recurrence, date: AccountingDate) {
  if (date < rule.starts_on) return false;
  if (rule.frequency === 'once') return date === rule.starts_on;
  if (rule.cadence === 'weekly') {
    return Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${rule.starts_on}T00:00:00Z`)) / 86_400_000) % 7 === 0;
  }
  const step = rule.subscription_months === 12 ? 12 : monthStep(rule);
  return (monthIndex(date) - monthIndex(rule.starts_on)) % step === 0 && date === calendarDate(rule, date);
}

/** Average monthly cost in minor units: weekly x52/12, quarterly /3, yearly /12. One-off rules cost nothing per month. */
export function monthlyCostMinor(rule: Recurrence) {
  return Number(monthlyAverageMinor(annualCostMinor(rule)));
}

/** Round the monthly average of an annual cost to the nearest minor unit. */
export function monthlyAverageMinor(annual: bigint) {
  return (annual + 6n) / 12n;
}

/** Annualized contract cost before rounding the monthly average. */
export function annualCostMinor(rule: Recurrence) {
  if (rule.frequency === 'once') return 0n;
  const charges = rule.cadence === 'weekly' ? 52 : 12 / (rule.subscription_months ?? monthStep(rule));
  return BigInt(rule.amount_minor) * BigInt(charges);
}

export type OccurrenceException = {
  recurrence_id: string;
  date: AccountingDate;
  amount_minor: number | null;
  skipped: 0 | 1;
  movement_id: string | null;
};

export type Occurrence = {
  id: string;
  date: AccountingDate;
  rule: Recurrence;
  amountMinor: number;
  status: 'pending' | 'skipped' | 'linked';
  movementId?: string;
};

export function dayOffset(date: AccountingDate, days: number) {
  const utc = new Date(`${date}T00:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + days);
  return parseAccountingDate(utc.toISOString().slice(0, 10));
}

function calendarDate(rule: Recurrence, month: AccountingDate): AccountingDate {
  const end = new Date(`${month.slice(0, 7)}-01T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  const day = Math.min(Number(rule.starts_on.slice(8)), end.getUTCDate());
  return parseAccountingDate(`${month.slice(0, 7)}-${String(day).padStart(2, '0')}`);
}

export function validateRecurrence(rule: Recurrence, account: LedgerAccount | undefined) {
  if (typeof rule.id !== 'string' || !rule.id.trim() || typeof rule.name !== 'string' || !rule.name.trim() || !account ||
      (rule.kind !== 'expense' && rule.kind !== 'income') ||
      (rule.frequency !== 'once' && rule.frequency !== 'monthly') ||
      (rule.cadence != null && (!cadences.includes(rule.cadence) || rule.frequency !== 'monthly' || rule.subscription_months != null)) ||
      (rule.estimated !== 0 && rule.estimated !== 1)) throw new Error('Invalid recurrence');
  parseAccountingDate(rule.starts_on);
  if (rule.subscription_months != null &&
      ((rule.subscription_months !== 1 && rule.subscription_months !== 12) || rule.kind !== 'expense' || rule.frequency !== 'monthly')) {
    throw new Error('Invalid subscription interval');
  }
  if (rule.ends_before != null) {
    if (!rule.subscription_months) throw new Error('Invalid subscription end date');
    parseAccountingDate(rule.ends_before);
  }
  if (rule.recurrence_ends_before != null) {
    if (rule.subscription_months || rule.frequency !== 'monthly') throw new Error('Invalid recurrence end date');
    parseAccountingDate(rule.recurrence_ends_before);
  }
  if (moneyFromMinorUnits(rule.amount_minor, account.currency).minorUnits <= 0) throw new Error('Expected a positive amount');
}

export function canLinkOccurrence(rule: Recurrence, movement: Movement | undefined) {
  return !!movement && (movement.type === 'expense' || movement.type === 'income') &&
    movement.type === rule.kind && movement.accountId === rule.account_id;
}

export function validateOccurrenceException(exception: OccurrenceException, rule: Recurrence, movement?: Movement) {
  const date = parseAccountingDate(exception.date);
  if (!isScheduledDate(rule, date) ||
      (exception.skipped !== 0 && exception.skipped !== 1) ||
      (exception.amount_minor !== null && (!Number.isSafeInteger(exception.amount_minor) || exception.amount_minor <= 0)) ||
      (exception.movement_id !== null && (exception.skipped === 1 || !canLinkOccurrence(rule, movement)))) {
    throw new Error('Invalid occurrence');
  }
}

export function calendarOccurrences(
  rules: readonly Recurrence[], exceptions: readonly OccurrenceException[], from: AccountingDate, through: AccountingDate,
) {
  const id = (ruleId: string, date: AccountingDate) => JSON.stringify([ruleId, date]);
  const overrides = new Map(exceptions.map(item => [id(item.recurrence_id, item.date), item]));
  const occurrences: Occurrence[] = [];
  for (const rule of rules) {
    function add(date: AccountingDate) {
      if (date < from || date > through || date < rule.starts_on) return;
      const key = id(rule.id, date);
      const override = overrides.get(key);
      const endsBefore = rule.ends_before ?? rule.recurrence_ends_before;
      if (endsBefore && date >= endsBefore && !override?.movement_id) return;
      occurrences.push({
        id: key, date, rule, amountMinor: override?.amount_minor ?? rule.amount_minor,
        status: override?.movement_id ? 'linked' : override?.skipped ? 'skipped' : 'pending',
        movementId: override?.movement_id ?? undefined,
      });
    }
    if (rule.frequency === 'once') {
      add(rule.starts_on);
      continue;
    }
    if (rule.cadence === 'weekly') {
      const first = from > rule.starts_on ? from : rule.starts_on;
      const skip = Math.ceil((Date.parse(`${first}T00:00:00Z`) - Date.parse(`${rule.starts_on}T00:00:00Z`)) / (7 * 86_400_000));
      for (let date = dayOffset(rule.starts_on, skip * 7); date <= through; date = dayOffset(date, 7)) add(date);
      continue;
    }
    const step = rule.subscription_months === 12 ? 12 : monthStep(rule);
    const first = from > rule.starts_on ? from : rule.starts_on;
    for (const month = new Date(`${first.slice(0, 7)}-01T00:00:00Z`);
      month.getUTCFullYear() <= 9999 && month.toISOString().slice(0, 7) <= through.slice(0, 7);
      month.setUTCMonth(month.getUTCMonth() + 1)
    ) {
      const firstDay = parseAccountingDate(month.toISOString().slice(0, 10));
      if ((monthIndex(firstDay) - monthIndex(rule.starts_on)) % step === 0) add(calendarDate(rule, firstDay));
    }
  }
  return occurrences.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

export type Scenario =
  | { kind: 'add'; accountId: string; date: AccountingDate; amountMinor: number }
  | { kind: 'move'; id: string; date: AccountingDate };

export function futureLedgerChanges(
  accounts: ReadonlyMap<string, AccountRef>, accountId: string, movements: readonly Movement[], after: AccountingDate,
  labels = { transfer: 'Giroconto', movement: 'Movimento registrato' },
) {
  return movements.filter(movement => movement.date > after).flatMap(movement =>
    getMovementPostings(movement, accounts).filter(posting => posting.accountId === accountId).map(posting => ({
      id: movement.id, date: movement.date,
      label: movement.type === 'transfer' ? [labels.transfer, movement.note].filter(Boolean).join(', ') : movement.note || labels.movement,
      delta: posting.amount.minorUnits, estimated: false,
      registered: true,
    })),
  );
}

export function projectBalance(
  accountId: string, initial: Money, occurrences: readonly Occurrence[], from: AccountingDate, through: AccountingDate,
  scenario?: Scenario, registered: ReturnType<typeof futureLedgerChanges> = [],
  scenarioExpenseLabel = 'Uscita dello scenario',
) {
  const scheduled = occurrences.filter(item => item.rule.account_id === accountId && item.status === 'pending')
    .map(item => ({
      id: item.id,
      // A moved expense stays inside the window, so it never disappears from the projection.
      date: scenario?.kind === 'move' && scenario.id === item.id && item.rule.kind === 'expense'
        ? (scenario.date < from ? from : scenario.date > through ? through : scenario.date) : item.date,
      label: item.rule.name,
      delta: item.amountMinor * (item.rule.kind === 'expense' ? -1 : 1),
      estimated: item.rule.estimated === 1,
      registered: false,
    }));
  if (scenario?.kind === 'add' && scenario.accountId === accountId) {
    if (!Number.isSafeInteger(scenario.amountMinor) || scenario.amountMinor <= 0) throw new Error('Invalid scenario amount');
    scheduled.push({
      id: 'scenario', label: scenarioExpenseLabel, date: scenario.date, delta: -scenario.amountMinor, estimated: true, registered: false,
    });
  }
  scheduled.push(...registered);
  let balance = BigInt(initial.minorUnits);
  let min = initial;
  let minDate = from;
  const days = [];
  // Grouped once by day: a 12-month horizon walks 365 days (P2-03).
  const byDate = new Map<string, typeof scheduled>();
  for (const entry of scheduled) byDate.set(entry.date, [...(byDate.get(entry.date) ?? []), entry]);
  for (let date = from; date <= through; date = dayOffset(date, 1)) {
    const changes = byDate.get(date) ?? [];
    if (!changes.length) continue;
    for (const change of changes) balance += BigInt(change.delta);
    const closing = moneyFromMinorUnits(Number(balance), initial.currency);
    if (closing.minorUnits < min.minorUnits) {
      min = closing;
      minDate = date;
    }
    days.push({ date, changes, closing });
  }
  return { min, minDate, days };
}

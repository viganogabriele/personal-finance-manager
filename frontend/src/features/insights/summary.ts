import type { LedgerAccount, Movement } from '@/domain/ledger/ledger';
import type { CurrencyCode, ExactMoney } from '@/domain/ledger/money';

export type Period = { from: string; to: string };
export type Flow = 'expense' | 'income';

export function monthPeriod(month: string): Period {
  const end = new Date(`${month}-01T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return { from: `${month}-01`, to: end.toISOString().slice(0, 10) };
}

export function inPeriod(date: string, period: Period) {
  return date >= period.from && date <= period.to;
}

/** Currency used for headline totals: the one with most active accounts, EUR on ties. */
export function primaryCurrency(accounts: readonly LedgerAccount[]): CurrencyCode {
  const counts = new Map<CurrencyCode, number>();
  for (const account of accounts) if (!account.archived) counts.set(account.currency, (counts.get(account.currency) ?? 0) + 1);
  let best: CurrencyCode = 'EUR';
  let bestCount = counts.get('EUR') ?? 0;
  for (const [currency, count] of counts) if (count > bestCount) { best = currency; bestCount = count; }
  return best;
}

type Flowing = Extract<Movement, { type: 'expense' | 'income' }>;
function isFlow(movement: Movement): movement is Flowing {
  return movement.type === 'expense' || movement.type === 'income';
}

export function flowTotals(movements: readonly Movement[], period: Period | null, currency: CurrencyCode) {
  let income = 0n;
  let expense = 0n;
  let count = 0;
  for (const movement of movements) {
    if (!isFlow(movement) || movement.amount.currency !== currency || (period && !inPeriod(movement.date, period))) continue;
    count += 1;
    if (movement.type === 'income') income += BigInt(movement.amount.minorUnits);
    else expense += BigInt(movement.amount.minorUnits);
  }
  return {
    income: { currency, minorUnits: income },
    expense: { currency, minorUnits: expense },
    net: { currency, minorUnits: income - expense },
    count,
  };
}

/** One point per day of the period with income and expense in minor units. */
export function dailyFlow(movements: readonly Movement[], period: Period, currency: CurrencyCode) {
  const days: { date: string; income: bigint; expense: bigint }[] = [];
  const index = new Map<string, number>();
  for (let day = new Date(`${period.from}T00:00:00Z`); day.toISOString().slice(0, 10) <= period.to; day.setUTCDate(day.getUTCDate() + 1)) {
    const date = day.toISOString().slice(0, 10);
    index.set(date, days.length);
    days.push({ date, income: 0n, expense: 0n });
  }
  for (const movement of movements) {
    if (!isFlow(movement) || movement.amount.currency !== currency) continue;
    const position = index.get(movement.date);
    if (position === undefined) continue;
    days[position][movement.type] += BigInt(movement.amount.minorUnits);
  }
  return days;
}

export type CategoryTotal = { categoryId: string | null; amount: ExactMoney; share: number; count: number };

export function totalsByCategory(movements: readonly Movement[], period: Period, currency: CurrencyCode, flow: Flow): CategoryTotal[] {
  const totals = new Map<string | null, { minor: bigint; count: number }>();
  let sum = 0n;
  for (const movement of movements) {
    if (movement.type !== flow || movement.amount.currency !== currency || !inPeriod(movement.date, period)) continue;
    const key = movement.categoryId ?? null;
    const current = totals.get(key) ?? { minor: 0n, count: 0 };
    current.minor += BigInt(movement.amount.minorUnits);
    current.count += 1;
    totals.set(key, current);
    sum += BigInt(movement.amount.minorUnits);
  }
  return [...totals.entries()]
    .map(([categoryId, { minor, count }]) => ({ categoryId, amount: { currency, minorUnits: minor }, share: sum ? Number(minor) / Number(sum) : 0, count }))
    .sort((a, b) => a.amount.minorUnits === b.amount.minorUnits ? 0 : a.amount.minorUnits > b.amount.minorUnits ? -1 : 1);
}

/** Income and expense for the `count` months ending with `lastMonth` (inclusive). */
export function monthlyHistory(movements: readonly Movement[], lastMonth: string, count: number, currency: CurrencyCode) {
  const months: string[] = [];
  const date = new Date(`${lastMonth}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() - (count - 1));
  for (let i = 0; i < count; i++) {
    months.push(date.toISOString().slice(0, 7));
    date.setUTCMonth(date.getUTCMonth() + 1);
  }
  const values = new Map(months.map(month => [month, { month, income: 0n, expense: 0n }]));
  for (const movement of movements) {
    if (!isFlow(movement) || movement.amount.currency !== currency) continue;
    const bucket = values.get(movement.date.slice(0, 7));
    if (bucket) bucket[movement.type] += BigInt(movement.amount.minorUnits);
  }
  return months.map(month => values.get(month)!);
}

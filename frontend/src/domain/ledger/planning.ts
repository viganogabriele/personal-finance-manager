import { parseAccountingDate } from './accounting-date.ts';
import type { AccountingDate } from './accounting-date.ts';
import type { LedgerAccount, Movement } from './ledger.ts';
import { moneyFromMinorUnits } from './money.ts';
import type { CurrencyCode, Money } from './money.ts';

export type Budget = {
  id: string;
  month: string;
  currency: CurrencyCode;
  category_id: string | null;
  limit_minor: number;
};
export type SavingsGoal = { id: string; name: string; account_id: string; target_minor: number };
export type SavingsAllocation = { goal_id: string; movement_id: string };
export type ReferenceRate = { date: AccountingDate; usd_per_eur: string };
type ReportKind = 'income' | 'expense';
type ReportAmounts = { currency: CurrencyCode; kind: ReportKind; categoryId: string | null; amount: Money };

export function parseMonth(value: string) {
  if (!/^\d{4}-\d{2}$/.test(value)) throw new Error('Expected a month in YYYY-MM format');
  parseAccountingDate(`${value}-01`);
  return value;
}

export function cashFlow(movements: readonly Movement[], month: string) {
  parseMonth(month);
  const totals = new Map<string, { currency: CurrencyCode; kind: ReportKind; categoryId: string | null; units: bigint }>();
  function add(currency: CurrencyCode, kind: ReportKind, categoryId: string | null, minorUnits: number) {
    const key = JSON.stringify([currency, kind, categoryId]);
    const previous = totals.get(key);
    totals.set(key, { currency, kind, categoryId, units: (previous?.units ?? 0n) + BigInt(minorUnits) });
  }
  for (const movement of movements) {
    if ((movement.type !== 'expense' && movement.type !== 'income') || movement.date.slice(0, 7) !== month) continue;
    const { currency, minorUnits } = movement.amount;
    add(currency, movement.type, movement.categoryId ?? '', minorUnits);
    add(currency, movement.type, null, minorUnits);
  }
  return [...totals.values()].map(({ units, ...group }): ReportAmounts => ({
    ...group, amount: moneyFromMinorUnits(Number(units), group.currency),
  }));
}

export function budgetStatus(budget: Budget, cashFlowRows: readonly ReportAmounts[]) {
  const spent = cashFlowRows.find(row =>
    row.kind === 'expense' && row.currency === budget.currency && row.categoryId === budget.category_id,
  )?.amount.minorUnits ?? 0;
  return {
    spent: moneyFromMinorUnits(spent, budget.currency),
    remaining: moneyFromMinorUnits(budget.limit_minor - spent, budget.currency),
  };
}

export function savingsProgress(goal: SavingsGoal, allocations: readonly SavingsAllocation[], movements: ReadonlyMap<string, Movement>, currency: CurrencyCode) {
  let total = 0n;
  for (const allocation of allocations) {
    if (allocation.goal_id !== goal.id) continue;
    const movement = movements.get(allocation.movement_id);
    if (movement?.type === 'transfer' && movement.toAccountId === goal.account_id) {
      total += BigInt(movement.toAmount.minorUnits);
    }
  }
  return moneyFromMinorUnits(Number(total), currency);
}

export function totalsByCurrency(accounts: readonly LedgerAccount[], balances: ReadonlyMap<string, Money>) {
  const totals = new Map<CurrencyCode, bigint>();
  for (const account of accounts) {
    if (account.archived) continue;
    const balance = balances.get(account.id);
    if (balance) totals.set(account.currency, (totals.get(account.currency) ?? 0n) + BigInt(balance.minorUnits));
  }
  return [...totals].map(([currency, total]) => moneyFromMinorUnits(Number(total), currency));
}

function rateRatio(rate: string) {
  if (!/^\d+(?:\.\d{1,10})?$/.test(rate) || rate.length > 20) throw new Error('Invalid exchange rate');
  const [whole, decimals = ''] = rate.split('.');
  const value = BigInt(whole + decimals);
  if (value === 0n) throw new Error('Invalid exchange rate');
  return { value, scale: 10n ** BigInt(decimals.length) };
}

export function parseReferenceRate(date: string, value: string): ReferenceRate {
  rateRatio(value);
  return { date: parseAccountingDate(date), usd_per_eur: value };
}

export function eurReferenceTotal(totals: readonly Money[], rate?: ReferenceRate) {
  const usd = totals.find(total => total.currency === 'USD')?.minorUnits ?? 0;
  const eur = totals.find(total => total.currency === 'EUR')?.minorUnits ?? 0;
  if (usd === 0) return moneyFromMinorUnits(eur, 'EUR');
  if (!rate) return null;
  const { value, scale } = rateRatio(rate.usd_per_eur);
  const positive = BigInt(Math.abs(usd)) * scale;
  const rounded = (positive + value / 2n) / value;
  return moneyFromMinorUnits(Number(BigInt(eur) + (usd < 0 ? -rounded : rounded)), 'EUR');
}

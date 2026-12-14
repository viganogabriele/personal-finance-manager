import { parseAccountingDate } from './accounting-date.ts';
import type { AccountingDate } from './accounting-date.ts';
import { categorySlices } from './category-parts.ts';
import type { LedgerAccount, Movement } from './ledger.ts';
import { currencyDecimals, moneyFromMinorUnits, parseCurrencyCode } from './money.ts';
import type { CurrencyCode, ExactMoney, Money } from './money.ts';

export type Budget = {
  id: string;
  month: string;
  currency: CurrencyCode;
  category_id: string | null;
  limit_minor: number;
  /** First month the limit no longer applies; null while it is still valid. */
  ends_month: string | null;
};
export type SavingsGoal = { id: string; name: string; account_id: string; target_minor: number };
export type SavingsAllocation = { goal_id: string; movement_id: string };
export type ReferenceQuote = {
  date: AccountingDate;
  currency: CurrencyCode;
  unitsPerEuro: string;
  source: 'ecb' | 'frankfurter' | 'manual';
};
type ReportKind = 'income' | 'expense';
type ReportAmounts = { currency: CurrencyCode; kind: ReportKind; categoryId: string | null; amount: ExactMoney };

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
    // A split movement counts in each category with its part (P7-02); the overall row takes it whole.
    for (const slice of categorySlices(movement)) add(currency, movement.type, slice.categoryId ?? '', slice.minorUnits);
    add(currency, movement.type, null, minorUnits);
  }
  return [...totals.values()].map(({ units, ...group }): ReportAmounts => ({
    ...group, amount: { minorUnits: units, currency: group.currency },
  }));
}

/** Budgets in force during a month: one per currency and category, the latest that started on or before it. */
export function budgetsForMonth(budgets: readonly Budget[], month: string) {
  parseMonth(month);
  const found = new Map<string, Budget>();
  for (const budget of budgets) {
    if (budget.month > month || (budget.ends_month !== null && budget.ends_month <= month)) continue;
    const key = JSON.stringify([budget.currency, budget.category_id]);
    const previous = found.get(key);
    if (!previous || previous.month < budget.month) found.set(key, budget);
  }
  return [...found.values()];
}

export function budgetStatus(budget: Budget, cashFlowRows: readonly ReportAmounts[]) {
  const spent = cashFlowRows.find(row =>
    row.kind === 'expense' && row.currency === budget.currency && row.categoryId === budget.category_id,
  )?.amount.minorUnits ?? 0n;
  return {
    spent: { minorUnits: spent, currency: budget.currency },
    remaining: { minorUnits: BigInt(budget.limit_minor) - spent, currency: budget.currency },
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
  return [...totals].map(([currency, minorUnits]) => ({ currency, minorUnits }));
}

function rateRatio(rate: string) {
  if (!/^\d+(?:\.\d{1,10})?$/.test(rate) || rate.length > 20) throw new Error('Invalid exchange rate');
  const [whole, decimals = ''] = rate.split('.');
  const value = BigInt(whole + decimals);
  if (value === 0n) throw new Error('Invalid exchange rate');
  return { value, scale: 10n ** BigInt(decimals.length) };
}

export function parseReferenceQuote(date: string, code: string, unitsPerEuro: string, source: ReferenceQuote['source']): ReferenceQuote {
  const currency = parseCurrencyCode(code);
  if (currency === 'EUR' || (source !== 'ecb' && source !== 'frankfurter' && source !== 'manual')) throw new Error('Invalid reference quote');
  rateRatio(unitsPerEuro);
  return { date: parseAccountingDate(date), currency, unitsPerEuro, source };
}

/**
 * Quotes for one account: a rate written by hand for the account replaces the automatic quotes of its currency, even
 * the ECB ones published after it (otherwise the next refresh would silently override it).
 */
export function withManualQuote(quotes: readonly ReferenceQuote[], manual: ReferenceQuote | undefined): readonly ReferenceQuote[] {
  return manual ? [...quotes.filter(quote => quote.currency !== manual.currency), manual] : quotes;
}

export function referenceTotal(totals: readonly (Money | ExactMoney)[], quotes: readonly ReferenceQuote[] = [], target: CurrencyCode = 'EUR') {
  // The most recent quote wins for each currency, whatever the order of the list.
  const latest = new Map<string, ReferenceQuote>();
  for (const quote of quotes) {
    const known = latest.get(quote.currency);
    if (!known || quote.date >= known.date) latest.set(quote.currency, quote);
  }
  const byCurrency = new Map([...latest].map(([currency, quote]) => [currency, quote.unitsPerEuro]));
  byCurrency.set('EUR', '1');
  let total = 0n;
  for (const { currency, minorUnits } of totals) {
    if (currency === target) {
      total += BigInt(minorUnits);
    } else if (BigInt(minorUnits) !== 0n) {
      const rateText = byCurrency.get(currency);
      const targetRateText = byCurrency.get(target);
      if (!rateText || !targetRateText) return null;
      const rate = rateRatio(rateText);
      const targetRate = rateRatio(targetRateText);
      const divisor = rate.value * targetRate.scale * 10n ** BigInt(currencyDecimals[currency]);
      const units = (minorUnits < 0 ? -BigInt(minorUnits) : BigInt(minorUnits)) * rate.scale * targetRate.value * 10n ** BigInt(currencyDecimals[target]);
      const rounded = (units + divisor / 2n) / divisor;
      total += minorUnits < 0 ? -rounded : rounded;
    }
  }
  return { currency: target, minorUnits: total };
}

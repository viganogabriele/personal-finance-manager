import { basisPoints, investmentSummary } from '../../domain/ledger/investments.ts';
import type { AccountValuation, InvestmentSummary } from '../../domain/ledger/investments.ts';
import type { AccountRef, LedgerAccount, Movement } from '../../domain/ledger/ledger.ts';

/**
 * Sums of the investment accounts, converted into one currency: what was paid in, the value today (gross, before tax) and the
 * gain. `convert` returns null when a currency has no rate: that account is left out and listed in `missing`.
 */
export function portfolioFigures(input: {
  accounts: readonly LedgerAccount[];
  valuations: readonly AccountValuation[];
  movements: readonly Movement[];
  accountRefs: ReadonlyMap<string, AccountRef>;
  asOf: string;
  convert: (account: LedgerAccount, minorUnits: number) => number | null;
}) {
  const perAccount = new Map<string, InvestmentSummary>();
  const missing: LedgerAccount[] = [];
  let paid = 0;
  let value = 0;
  for (const account of input.accounts) {
    const summary = investmentSummary({ account, valuations: input.valuations, movements: input.movements, accounts: input.accountRefs, asOf: input.asOf });
    perAccount.set(account.id, summary);
    const convertedPaid = input.convert(account, summary.paid);
    const convertedValue = input.convert(account, summary.value);
    if (convertedPaid === null || convertedValue === null) { missing.push(account); continue; }
    paid += convertedPaid;
    value += convertedValue;
  }
  const gain = value - paid;
  return { paid, value, gain, basisPoints: basisPoints(gain, paid), perAccount, missing };
}

/** Match the donut's positive slices. Debt stays visible in the signed liquidity row. */
export function allocationPercent(liquidity: number, investments: number) {
  const invested = Math.max(0, investments);
  const assets = Math.max(0, liquidity) + invested;
  return assets ? invested / assets * 100 : null;
}

export function allocationLabel(share: number | null) {
  if (share === null) return '—';
  return share > 0 && share < 1 ? '<1 %' : `${Math.round(share)} %`;
}

/** Count both endpoints. Cash accounts keep the standard 30-day window. */
export function accountHistoryDays(first: string | undefined, end: string, investment: boolean) {
  if (!first || first > end) return 30;
  const span = Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / 86_400_000) + 1;
  return investment ? span : Math.max(30, span);
}

/** Only dated activity in the chart's accounts establishes portfolio history. */
export function portfolioHistoryDays(ids: ReadonlySet<string>, movements: readonly Movement[],
  valuations: readonly AccountValuation[], end: string) {
  let first: string | undefined;
  for (const row of valuations) {
    if (ids.has(row.account_id) && row.date <= end && (!first || row.date < first)) first = row.date;
  }
  for (const row of movements) {
    if (row.date > end || (first && row.date >= first)) continue;
    if (row.type === 'transfer' ? ids.has(row.fromAccountId) || ids.has(row.toAccountId) : ids.has(row.accountId)) {
      first = row.date;
    }
  }
  return first ? accountHistoryDays(first, end, true) : 0;
}

import { investmentValueSeries, isInvestmentAccount, paidOn } from '../../domain/ledger/investments.ts';
import type { LedgerAccount } from '@/domain/ledger/ledger';
import type { CurrencyCode, Money } from '@/domain/ledger/money';
import { parseReferenceQuote, referenceTotal, withManualQuote } from '../../domain/ledger/planning.ts';
import { accountBalanceHistory } from '../local-ledger/account-balance-history.ts';
import type { LedgerSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { shiftDay } from '../../ui/format.ts';

import { portfolioFigures } from './portfolio.ts';

/**
 * Total of the accounts that count in the total, in `currency`. Accounts whose currency has no exchange rate stay
 * out of the converted figure and are listed in `missing`, so the page always has one big number (AUDIT CON-01).
 * `trend` is the converted total of the last `days` days, `monthStart` the converted total at the end of last month,
 * `previousMonthStart` the one a month before.
 */
export function netWorth(snapshot: LedgerSnapshot, currency: CurrencyCode, end: string, days = 30) {
  const included = snapshot.accounts.filter(account => !account.archived && account.includeInTotal !== 0);
  const excluded = snapshot.accounts.filter(account => !account.archived && account.includeInTotal === 0).length;
  const manualQuotes = new Map(snapshot.manualRates.map(rate => [rate.account_id,
    parseReferenceQuote(rate.date, rate.currency, rate.units_per_eur, 'manual')]));
  const quotesFor = (account: LedgerAccount) => withManualQuote(snapshot.quotes, manualQuotes.get(account.id));
  const convert = (account: LedgerAccount, minorUnits: number) =>
    referenceTotal([{ currency: account.currency, minorUnits }], quotesFor(account), currency)?.minorUnits ?? null;
  const convertible = included.filter(account => convert(account, 1_000_000) !== null || account.currency === currency);
  const dayOfMonth = Number(end.slice(8, 10));
  const monthEnd = shiftDay(end, -dayOfMonth);
  const previousMonthEnd = shiftDay(monthEnd, -Number(monthEnd.slice(8, 10)));
  const span = Math.max(days, dayOfMonth + Number(monthEnd.slice(8, 10)) + 1);
  const balanceHistory = accountBalanceHistory(snapshot, snapshot.entries, included.map(account => account.id), end, span);
  // Investment accounts count at their value (valuations plus later deposits), the others at their balance.
  const movements = snapshot.entries.map(entry => entry.movement);
  const accountRefs = new Map(snapshot.accounts.map(account => [account.id, account]));
  const history = new Map(included.map(account => [account.id, isInvestmentAccount(account)
    ? investmentValueSeries(snapshot.valuations.filter(valuation => valuation.account_id === account.id), balanceHistory.get(account.id) ?? [],
      date => paidOn(account.id, movements, accountRefs, date))
    : balanceHistory.get(account.id) ?? []]));
  const totalAt = (index: number) => convertible.reduce((sum, account) => {
    const value = history.get(account.id)?.[index]?.value ?? 0;
    return sum + Number(convert(account, value) ?? 0n);
  }, 0);
  const trend = Array.from({ length: days }, (_, offset) => totalAt(span - days + offset));
  const indexOf = (date: string) => history.get(convertible[0]?.id ?? '')?.findIndex(point => point.date === date) ?? -1;
  const total = totalAt(span - 1);
  const monthStart = indexOf(monthEnd) >= 0 ? totalAt(indexOf(monthEnd)) : total;
  const previousMonthStart = indexOf(previousMonthEnd) >= 0 ? totalAt(indexOf(previousMonthEnd)) : monthStart;

  const todayValue = (account: LedgerAccount) => history.get(account.id)?.at(-1)?.value ?? 0;
  const unpriced = included.filter(account => !convertible.includes(account));
  function missingAmounts(accounts: LedgerAccount[]): Money[] {
    const totals = new Map<CurrencyCode, number>();
    for (const account of accounts) {
      const value = todayValue(account);
      if (value) totals.set(account.currency, (totals.get(account.currency) ?? 0) + value);
    }
    return [...totals].map(([currency, minorUnits]) => ({ currency, minorUnits }));
  }
  const accountValues = new Map(convertible.map(account =>
    [account.id, Number(convert(account, todayValue(account)))] as const));
  const liquidity = convertible.filter(account => !isInvestmentAccount(account))
    .reduce((sum, account) => sum + accountValues.get(account.id)!, 0);
  const investments = portfolioFigures({
    accounts: snapshot.accounts.filter(account => !account.archived && isInvestmentAccount(account)),
    valuations: snapshot.valuations, movements, accountRefs, asOf: end,
    convert: (account, minorUnits) => {
      if (account.includeInTotal === 0) return null;
      const value = convert(account, minorUnits);
      return value === null ? null : Number(value);
    },
  });

  return {
    total: { currency, minorUnits: total } as Money,
    /** Everything that is not an investment account, and the investment accounts (value, paid in and gross gain) in `currency`. */
    liquidity: { currency, minorUnits: liquidity } as Money,
    investments: {
      value: { currency, minorUnits: investments.value } as Money, paid: { currency, minorUnits: investments.paid } as Money,
      gain: { currency, minorUnits: investments.gain } as Money, basisPoints: investments.basisPoints, summaries: investments.perAccount,
      missing: missingAmounts(unpriced.filter(isInvestmentAccount)),
      count: convertible.filter(isInvestmentAccount).length,
    },
    trend,
    monthStart,
    previousMonthStart,
    missing: missingAmounts(unpriced),
    accountValues,
    included,
    excluded,
    manualQuotes,
  };
}

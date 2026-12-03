import { investmentValueSeries, isInvestmentAccount, paidOn } from '@/domain/ledger/investments';
import type { LedgerAccount } from '@/domain/ledger/ledger';
import type { CurrencyCode, Money } from '@/domain/ledger/money';
import { parseReferenceQuote, referenceTotal } from '@/domain/ledger/planning';
import type { ReferenceQuote } from '@/domain/ledger/planning';
import { accountAppearance } from '@/features/insights/rows';
import { accountBalanceHistory } from '@/features/local-ledger/account-balance-history';
import type { LedgerSnapshot } from '@/features/local-ledger/use-local-snapshot';
import { shiftDay } from '@/ui/format';

import { portfolioFigures } from './portfolio';

export type AccountKind = 'bank' | 'card' | 'cash' | 'savings' | 'investment';

/** Order and names of the account groups on Conti. */
export const kindGroups: { kind: AccountKind; title: string }[] = [
  { kind: 'bank', title: 'Conti correnti' },
  { kind: 'card', title: 'Carte' },
  { kind: 'cash', title: 'Contanti' },
  { kind: 'savings', title: 'Risparmi' },
  { kind: 'investment', title: 'Investimenti' },
];
export const kindLabels: Record<AccountKind, string> = {
  bank: 'Conto', card: 'Carta', cash: 'Contanti', savings: 'Risparmi', investment: 'Investimenti',
};

/** The account's type: the one saved in the account or, for accounts imported from 1Money, the one its icon suggests. */
export function accountKind(account: LedgerAccount): AccountKind {
  if (account.kind) return account.kind;
  const icon = accountAppearance(account).icon;
  return icon === 'money' ? 'cash' : icon === 'savings' ? 'savings' : icon === 'balance' ? 'card' : 'bank';
}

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
  const quotesFor = (account: LedgerAccount): readonly ReferenceQuote[] => {
    const manual = manualQuotes.get(account.id);
    return manual ? [...snapshot.quotes, manual] : snapshot.quotes;
  };
  const convert = (account: LedgerAccount, minorUnits: number) =>
    referenceTotal([{ currency: account.currency, minorUnits }], quotesFor(account), currency)?.minorUnits ?? null;
  const convertible = included.filter(account => convert(account, 1_000_000) !== null || account.currency === currency);
  const missingByCurrency = new Map<CurrencyCode, number>();
  for (const account of included) {
    if (convertible.includes(account)) continue;
    const balance = snapshot.balances.get(account.id)?.minorUnits ?? 0;
    missingByCurrency.set(account.currency, (missingByCurrency.get(account.currency) ?? 0) + balance);
  }

  const dayOfMonth = Number(end.slice(8, 10));
  const monthEnd = shiftDay(end, -dayOfMonth);
  const previousMonthEnd = shiftDay(monthEnd, -Number(monthEnd.slice(8, 10)));
  const span = Math.max(days, dayOfMonth + Number(monthEnd.slice(8, 10)) + 1);
  const balanceHistory = accountBalanceHistory(snapshot, snapshot.entries, convertible.map(account => account.id), end, span);
  // Investment accounts count at their value (valuations plus later deposits), the others at their balance.
  const movements = snapshot.entries.map(entry => entry.movement);
  const accountRefs = new Map(snapshot.accounts.map(account => [account.id, account]));
  const history = new Map(convertible.map(account => [account.id, isInvestmentAccount(account)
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
  const byKind = new Map<AccountKind, number>();
  for (const account of convertible) {
    const kind = accountKind(account);
    byKind.set(kind, (byKind.get(kind) ?? 0) + Number(convert(account, todayValue(account)) ?? 0n));
  }
  const investments = portfolioFigures({
    accounts: convertible.filter(isInvestmentAccount), valuations: snapshot.valuations, movements, accountRefs, asOf: end,
    convert: (account, minorUnits) => { const value = convert(account, minorUnits); return value === null ? null : Number(value); },
  });

  return {
    total: { currency, minorUnits: total } as Money,
    /** Everything that is not an investment account, and the investment accounts (value, paid in and gross gain) in `currency`. */
    liquidity: { currency, minorUnits: total - investments.value } as Money,
    investments: {
      value: { currency, minorUnits: investments.value } as Money, paid: { currency, minorUnits: investments.paid } as Money,
      gain: { currency, minorUnits: investments.gain } as Money, basisPoints: investments.basisPoints, summaries: investments.perAccount,
      count: convertible.filter(isInvestmentAccount).length,
    },
    trend,
    monthStart,
    previousMonthStart,
    missing: [...missingByCurrency].filter(([, value]) => value !== 0).map(([code, minorUnits]) => ({ currency: code, minorUnits }) as Money),
    byKind,
    included,
    excluded,
    manualQuotes,
  };
}

/** Converted value of one account's balance in `currency`, or undefined without a rate. */
export function convertedBalance(snapshot: LedgerSnapshot, account: LedgerAccount, currency: CurrencyCode): Money | undefined {
  if (account.currency === currency) return undefined;
  const balance = snapshot.balances.get(account.id)?.minorUnits ?? 0;
  const manual = snapshot.manualRates.find(rate => rate.account_id === account.id);
  const quotes = manual ? [...snapshot.quotes, parseReferenceQuote(manual.date, manual.currency, manual.units_per_eur, 'manual')] : snapshot.quotes;
  const value = referenceTotal([{ currency: account.currency, minorUnits: balance }], quotes, currency);
  return value ? { currency, minorUnits: Number(value.minorUnits) } : undefined;
}

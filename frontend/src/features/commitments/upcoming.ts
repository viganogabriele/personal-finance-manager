import type { AccountingDate } from '../../domain/ledger/accounting-date.ts';
import { calendarOccurrences, dayOffset } from '../../domain/ledger/forecast.ts';
import type { Occurrence, OccurrenceException, Recurrence } from '../../domain/ledger/forecast.ts';
import { isInvestmentAccount } from '../../domain/ledger/investments.ts';
import type { LedgerAccount } from '../../domain/ledger/ledger.ts';
import type { CurrencyCode } from '../../domain/ledger/money.ts';

export type UpcomingInput = {
  accounts: readonly LedgerAccount[];
  recurrences: readonly Recurrence[];
  occurrenceExceptions: readonly OccurrenceException[];
};

export type UpcomingItem = {
  occurrence: Occurrence;
  account: LedgerAccount;
  /** Signed amount in the account currency: negative for an expense, positive for an income. */
  amount: { currency: CurrencyCode; minorUnits: number };
};

/**
 * The scheduled payments and incomes still to come in the next `days` days (today included), across every open
 * account that counts as cash (investment and archived accounts are left out, as in the forecast). Skipped
 * occurrences and the ones already linked to a movement are not "to come". Sorted by date, then expenses first,
 * then by name, so the list reads the same on every device.
 */
export function upcomingOccurrences(data: UpcomingInput, today: AccountingDate, days = 30) {
  const accounts = new Map(data.accounts.filter(account => !account.archived && !isInvestmentAccount(account)).map(account => [account.id, account]));
  const rules = data.recurrences.filter(rule => accounts.has(rule.account_id));
  const items: UpcomingItem[] = [];
  const outgoing = new Map<CurrencyCode, number>();
  for (const occurrence of calendarOccurrences(rules, data.occurrenceExceptions, today, dayOffset(today, days - 1))) {
    if (occurrence.status !== 'pending') continue;
    const account = accounts.get(occurrence.rule.account_id)!;
    const expense = occurrence.rule.kind === 'expense';
    items.push({ occurrence, account, amount: { currency: account.currency, minorUnits: occurrence.amountMinor * (expense ? -1 : 1) } });
    if (expense) outgoing.set(account.currency, (outgoing.get(account.currency) ?? 0) + occurrence.amountMinor);
  }
  items.sort((a, b) => a.occurrence.date.localeCompare(b.occurrence.date)
    || Number(b.occurrence.rule.kind === 'expense') - Number(a.occurrence.rule.kind === 'expense')
    || a.occurrence.rule.name.localeCompare(b.occurrence.rule.name));
  return { items, outgoing };
}

/** Where a single occurrence opens: the calendar of its account, on its 30-day window, with the occurrence selected. */
export function occurrenceHref(item: Pick<UpcomingItem, 'occurrence' | 'account'>) {
  return { pathname: '/forecast', params: { account: item.account.id, from: item.occurrence.date, occurrence: item.occurrence.id } } as const;
}

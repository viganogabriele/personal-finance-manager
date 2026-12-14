import type { AccountingDate } from '../../domain/ledger/accounting-date.ts';
import type { OccurrenceException, Recurrence } from '../../domain/ledger/forecast.ts';
import { isInvestmentAccount } from '../../domain/ledger/investments.ts';
import type { LedgerAccount, Movement } from '../../domain/ledger/ledger.ts';
import type { Money } from '../../domain/ledger/money.ts';
import { ownShareMovements } from '../../domain/ledger/reimbursements.ts';
import type { Reimbursements } from '../../domain/ledger/reimbursements.ts';
import { formatAmount, monthLabel, shortDayLabel } from '../../ui/format.ts';
import type { Language } from '../../ui/format.ts';
import { upcomingOccurrences } from '../commitments/upcoming.ts';
import { flowTotals, monthPeriod, primaryCurrency } from '../insights/summary.ts';

/**
 * P3-04 · What the widgets show, written by the app into the App Group at every save (the widgets never read the
 * database). With the amounts hidden nothing but names and dates leaves the app.
 */
export type WidgetData = {
  hidden: boolean;
  /** The day and month the figures belong to: after midnight the widget shows `zero` until the app writes again. */
  day: string;
  month: string;
  /** 0 in the main currency, formatted ("0,00 €"); absent when amounts are hidden. */
  zero?: string;
  language: Language;
  spentToday?: string;
  spentMonth?: string;
  monthName: string;
  accounts: { name: string; balance?: string }[];
  next?: { name: string; date: string; day: string; amount?: string };
  labels: { today: string; month: string; accounts: string; next: string; add: string; empty: string };
};

export function widgetData(input: {
  accounts: readonly LedgerAccount[];
  balances: ReadonlyMap<string, Money>;
  movements: readonly Movement[];
  reimbursements: Reimbursements;
  recurrences: readonly Recurrence[];
  occurrenceExceptions: readonly OccurrenceException[];
  preferredCurrency?: string;
  today: AccountingDate;
  language: Language;
  hidden: boolean;
  t: (message: string) => string;
}): WidgetData {
  const { hidden, language, t } = input;
  const cash = input.accounts.filter(account => !account.archived && !isInvestmentAccount(account));
  const currency = primaryCurrency(cash, input.preferredCurrency);
  const personal = ownShareMovements(input.movements, input.reimbursements);
  const month = input.today.slice(0, 7);
  const amount = (value: Money | { currency: Money['currency']; minorUnits: bigint }) => (hidden ? undefined : formatAmount(value, language));
  // The favourite accounts, else the first ones of the list (as in Conti).
  const favorites = cash.filter(account => account.favorite === 1);
  const shown = (favorites.length ? favorites : cash).slice(0, 3);
  const balance = (id: string) => input.balances.get(id);
  const upcoming = upcomingOccurrences(input, input.today).items.find(item => item.occurrence.rule.kind === 'expense');
  return {
    hidden, day: input.today, month, language,
    ...(hidden ? {} : { zero: formatAmount({ currency, minorUnits: 0 }, language) }),
    spentToday: amount(flowTotals(personal, { from: input.today, to: input.today }, currency).expense),
    spentMonth: amount(flowTotals(personal, monthPeriod(month), currency).expense),
    monthName: monthLabel(month, language, false),
    accounts: shown.map(account => {
      const value = balance(account.id);
      return { name: account.name, ...(value && !hidden ? { balance: formatAmount(value, language) } : {}) };
    }),
    ...(upcoming ? { next: {
      name: upcoming.occurrence.rule.name, date: shortDayLabel(upcoming.occurrence.date, language, input.today.slice(0, 4)), day: upcoming.occurrence.date,
      ...(hidden ? {} : { amount: formatAmount(upcoming.amount, language, true) }),
    } } : {}),
    labels: { today: t('Oggi'), month: t('Nel mese'), accounts: t('Conti'), next: t('Prossima scadenza'), add: t('Nuova spesa'), empty: t('Apri Quadra') },
  };
}

/** Whether the widgets hide the amounts: the person's choice ("Importi nei widget"), else the app lock. */
export const widgetAmountsHidden = (lockActive: boolean, choice: boolean | null) => choice ?? lockActive;

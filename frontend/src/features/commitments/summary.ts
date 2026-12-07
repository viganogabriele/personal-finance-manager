import type { AccountingDate } from '../../domain/ledger/accounting-date.ts';
import { annualCostMinor, calendarOccurrences, dayOffset, monthlyAverageMinor } from '../../domain/ledger/forecast.ts';
import type { OccurrenceException, Recurrence } from '../../domain/ledger/forecast.ts';
import type { LedgerAccount, Movement } from '../../domain/ledger/ledger.ts';
import type { CurrencyCode, Money } from '../../domain/ledger/money.ts';
import { shareProgress } from '../../domain/ledger/reimbursements.ts';
import type { Person, Reimbursements } from '../../domain/ledger/reimbursements.ts';

/** The part of the ledger snapshot the Impegni page reads. Nothing is stored: every figure comes from today's data. */
export type CommitmentsInput = {
  accounts: readonly LedgerAccount[];
  balances: ReadonlyMap<string, Money>;
  entries: readonly { movement: Movement }[];
  reimbursements: Reimbursements;
  personalLoans: readonly { account_id: string; person_id: string }[];
  recurrences: readonly Recurrence[];
  occurrenceExceptions: readonly OccurrenceException[];
};

export type CurrencyTotals = Map<CurrencyCode, number>;

export type OpenShare = {
  id: string; person: Person; expense: Extract<Movement, { type: 'expense' | 'income' }>;
  currency: CurrencyCode; total: number; received: number; remaining: number;
};
export type Loan = {
  account: LedgerAccount; person: Person | undefined; currency: CurrencyCode; original: number; remaining: number;
};
export type RecurringItem = {
  rule: Recurrence; account: LedgerAccount; currency: CurrencyCode; monthly: number; annual: bigint; next?: { date: AccountingDate; amountMinor: number };
};
export type PersonOwing = { person: Person; totals: CurrencyTotals };

function add(totals: CurrencyTotals, currency: CurrencyCode, units: number) {
  totals.set(currency, (totals.get(currency) ?? 0) + units);
}

export function monthlyRecurringTotals(items: readonly Pick<RecurringItem, 'currency' | 'annual'>[]): CurrencyTotals {
  const annualTotals = new Map<CurrencyCode, bigint>();
  for (const { currency, annual } of items) {
    annualTotals.set(currency, (annualTotals.get(currency) ?? 0n) + annual);
  }
  return new Map([...annualTotals].map(([currency, annual]) => [currency, Number(monthlyAverageMinor(annual))]));
}

/** Amount lent or borrowed at the start: the opening balance or the transfer that created the loan account. */
export function originalAmount(account: LedgerAccount, entries: CommitmentsInput['entries']) {
  const movement = entries.find(entry => entry.movement.id === account.id)?.movement;
  if (movement?.type === 'opening') return Math.abs(movement.amount.minorUnits);
  if (movement?.type === 'transfer') return Math.abs((account.type === 'liability' ? movement.fromAmount : movement.toAmount).minorUnits);
  return undefined;
}

export function commitmentsSummary(data: CommitmentsInput, today: AccountingDate) {
  const people = new Map(data.reimbursements.people.map(person => [person.id, person]));
  const expenses = new Map<string, OpenShare['expense']>();
  for (const { movement } of data.entries) if (movement.type === 'expense') expenses.set(movement.id, movement);

  const receivable: OpenShare[] = [];
  for (const share of shareProgress(data.reimbursements)) {
    const expense = expenses.get(share.expense_id);
    const person = people.get(share.person_id);
    if (!expense || !person || share.remaining <= 0) continue;
    receivable.push({ id: share.id, person, expense, currency: expense.amount.currency, total: share.minor_units,
      received: share.received, remaining: share.remaining });
  }
  receivable.sort((a, b) => b.expense.date.localeCompare(a.expense.date) || a.id.localeCompare(b.id));
  const receivableTotals: CurrencyTotals = new Map();
  for (const share of receivable) add(receivableTotals, share.currency, share.remaining);

  const loans = (type: 'asset' | 'liability') => {
    const result: Loan[] = [];
    const totals: CurrencyTotals = new Map();
    for (const link of data.personalLoans) {
      const account = data.accounts.find(item => item.id === link.account_id);
      const balance = data.balances.get(link.account_id);
      if (!account || !balance || account.type !== type || account.archived) continue;
      const remaining = balance.minorUnits * (type === 'liability' ? -1 : 1);
      if (remaining <= 0) continue;
      result.push({ account, person: people.get(link.person_id), currency: account.currency, remaining,
        original: Math.max(remaining, originalAmount(account, data.entries) ?? remaining) });
      add(totals, account.currency, remaining);
    }
    return { loans: result, totals };
  };
  const lent = loans('asset');
  const owed = loans('liability');

  const accounts = new Map(data.accounts.map(account => [account.id, account]));
  const subscriptions = data.recurrences.filter(rule => rule.kind === 'expense' && rule.frequency === 'monthly' &&
    (!(rule.ends_before ?? rule.recurrence_ends_before) || (rule.ends_before ?? rule.recurrence_ends_before)! > today));
  const nextCharge = new Map<string, { date: AccountingDate; amountMinor: number }>();
  for (const item of calendarOccurrences(subscriptions, data.occurrenceExceptions, today, dayOffset(today, 366))) {
    if (item.status === 'pending' && !nextCharge.has(item.rule.id)) nextCharge.set(item.rule.id, { date: item.date, amountMinor: item.amountMinor });
  }
  const recurring: RecurringItem[] = [];
  for (const rule of subscriptions) {
    const account = accounts.get(rule.account_id);
    if (!account) continue;
    const annual = annualCostMinor(rule);
    recurring.push({ rule, account, currency: account.currency, monthly: Number(monthlyAverageMinor(annual)), annual, next: nextCharge.get(rule.id) });
  }
  const monthlyTotals = monthlyRecurringTotals(recurring);
  recurring.sort((a, b) => (a.next?.date ?? '9999').localeCompare(b.next?.date ?? '9999') || a.rule.name.localeCompare(b.rule.name));

  // People: what each one owes you, from open reimbursement shares and from loans made to them.
  const owing = new Map<string, PersonOwing>();
  const credit = (person: Person, currency: CurrencyCode, units: number) => {
    const entry = owing.get(person.id) ?? { person, totals: new Map() };
    add(entry.totals, currency, units);
    owing.set(person.id, entry);
  };
  for (const share of receivable) credit(share.person, share.currency, share.remaining);
  for (const loan of lent.loans) if (loan.person) credit(loan.person, loan.currency, loan.remaining);
  const peopleOwing = [...owing.values()].sort((a, b) => a.person.name.localeCompare(b.person.name));

  // What the recurring payments will take in the next 30 days (today included), per currency.
  const upcoming = calendarOccurrences(subscriptions, data.occurrenceExceptions, today, dayOffset(today, 29)).filter(item => item.status === 'pending');
  const upcomingTotals: CurrencyTotals = new Map();
  for (const item of upcoming) {
    const account = accounts.get(item.rule.account_id);
    if (account) add(upcomingTotals, account.currency, item.amountMinor);
  }

  // Owed to you, in one figure: open shares and loans made.
  const owedToYouTotals: CurrencyTotals = new Map(receivableTotals);
  for (const [currency, units] of lent.totals) add(owedToYouTotals, currency, units);

  return {
    receivable, receivableTotals,
    lent: lent.loans, lentTotals: lent.totals,
    owed: owed.loans, owedTotals: owed.totals,
    recurring, monthlyTotals, calendar: calendarOccurrences(subscriptions, data.occurrenceExceptions, today, dayOffset(today, 13)),
    peopleOwing,
    upcoming, upcomingTotals, owedToYouTotals,
    empty: receivable.length + lent.loans.length + owed.loans.length + recurring.length === 0,
  };
}

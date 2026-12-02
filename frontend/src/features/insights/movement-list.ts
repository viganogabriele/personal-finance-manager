import type { Movement } from '../../domain/ledger/ledger.ts';
import type { CurrencyCode } from '../../domain/ledger/money.ts';
import { incomeWithoutRefunds, shareProgress } from '../../domain/ledger/reimbursements.ts';
import type { ExpenseOutcome, Person, Reimbursements } from '../../domain/ledger/reimbursements.ts';

import { flowTotals, inPeriod } from './summary.ts';
import type { Period } from './summary.ts';

export type Entry = { movement: Movement; tag: string };
export type MovementKind = '' | 'expense' | 'income' | 'transfer';
export type ListFilters = {
  kind: MovementKind;
  period: Period | null;
  /** A single day picked on the daily bars; narrows the period. */
  day: string;
  accountId: string;
  categoryId: string;
  personId: string;
  currency: CurrencyCode | '';
  term: string;
};
export type ListLookup = {
  accounts: ReadonlyMap<string, { name: string }>;
  categories: ReadonlyMap<string, { name: string; type: 'expense' | 'income' }>;
};

function matchesCategory(movement: Movement, categoryId: string) {
  if (!categoryId) return true;
  if (movement.type !== 'expense' && movement.type !== 'income') return false;
  return categoryId === 'none' ? !movement.categoryId : movement.categoryId === categoryId;
}

/** Expense ids that include the person, and deposit ids that repaid one of their shares. */
function personMovementIds(reimbursements: Reimbursements, personId: string) {
  const shares = new Map(reimbursements.shares.map(share => [share.id, share]));
  const ids = new Set<string>();
  for (const share of reimbursements.shares) if (share.person_id === personId) ids.add(share.expense_id);
  for (const receipt of reimbursements.receipts) if (shares.get(receipt.share_id)?.person_id === personId) ids.add(receipt.payment_id);
  return ids;
}

/** The rows of the list: every filter applied, newest first. */
export function filterEntries<E extends Entry>(entries: readonly E[], filters: ListFilters, lookup: ListLookup, reimbursements: Reimbursements): E[] {
  const { kind, period, day, accountId, categoryId, personId, currency, term } = filters;
  const people = personId ? personMovementIds(reimbursements, personId) : undefined;
  return entries.filter(({ movement, tag }) => {
    if (kind && movement.type !== kind) return false;
    if (period && !inPeriod(movement.date, period)) return false;
    if (day && movement.date !== day) return false;
    if (people && !people.has(movement.id)) return false;
    if (accountId && (movement.type === 'transfer'
      ? movement.fromAccountId !== accountId && movement.toAccountId !== accountId
      : movement.accountId !== accountId)) return false;
    if (!matchesCategory(movement, categoryId)) return false;
    if (currency) {
      if (movement.type !== 'transfer') {
        if (movement.amount.currency !== currency) return false;
      } else if (accountId === movement.toAccountId ? movement.toAmount.currency !== currency
        : accountId === movement.fromAccountId ? movement.fromAmount.currency !== currency
        : movement.fromAmount.currency !== currency && movement.toAmount.currency !== currency) return false;
    }
    if (!term) return true;
    const category = (movement.type === 'expense' || movement.type === 'income') && movement.categoryId
      ? lookup.categories.get(movement.categoryId)?.name : '';
    const accounts = movement.type === 'transfer'
      ? [lookup.accounts.get(movement.fromAccountId)?.name, lookup.accounts.get(movement.toAccountId)?.name]
      : [lookup.accounts.get(movement.accountId)?.name];
    return [movement.note, tag, category, ...accounts].some(value => (value ?? '').toLocaleLowerCase('it-IT').includes(term));
  }).sort((a, b) => b.movement.date.localeCompare(a.movement.date));
}

/**
 * Totals of the rows shown, in one currency. Uscite and Entrate are the sums of the expense and income rows; the part of
 * an income row that repays an expense is split out as Rimborsi (C1's `incomeWithoutRefunds`), so Entrate + Rimborsi is
 * exactly the sum of the income rows and Netto is exactly the sum of all signed rows.
 */
export function listTotals(movements: readonly Movement[], reimbursements: Reimbursements, currency: CurrencyCode) {
  const raw = flowTotals(movements, null, currency);
  const income = flowTotals(incomeWithoutRefunds(movements, reimbursements), null, currency).income.minorUnits;
  const refunds = raw.income.minorUnits - income;
  return {
    expense: raw.expense.minorUnits,
    income,
    refunds,
    net: raw.net.minorUnits,
    count: raw.count,
  };
}

/** Signed sum of the income and expense rows of each day, per currency (the figure next to each day heading). */
export function dayNets(movements: readonly Movement[]) {
  const days = new Map<string, Map<CurrencyCode, bigint>>();
  for (const movement of movements) {
    if (movement.type !== 'income' && movement.type !== 'expense') continue;
    const { currency, minorUnits } = movement.amount;
    const totals = days.get(movement.date) ?? new Map<CurrencyCode, bigint>();
    days.set(movement.date, totals);
    totals.set(currency, (totals.get(currency) ?? 0n) + BigInt(minorUnits) * (movement.type === 'expense' ? -1n : 1n));
  }
  return days;
}

export type RefundStatus = {
  /** waiting: nothing received yet · partial: some received · returned: all received. */
  state: 'waiting' | 'partial' | 'returned';
  /** What the pill states: the amount still to receive, or the amount returned once settled. */
  amount: bigint;
  people: Person[];
};

/** Status pill of an expense, from C1's per-expense outcome; null when nobody owes anything. */
export function refundStatus(expenseId: string, outcomes: ReadonlyMap<string, ExpenseOutcome>, reimbursements: Reimbursements): RefundStatus | null {
  const outcome = outcomes.get(expenseId);
  if (!outcome || outcome.returned + outcome.pending === 0n) return null;
  const owners = new Set(reimbursements.shares.filter(share => share.expense_id === expenseId).map(share => share.person_id));
  const people = reimbursements.people.filter(person => owners.has(person.id));
  if (outcome.pending === 0n) return { state: 'returned', amount: outcome.returned, people };
  return { state: outcome.returned > 0n ? 'partial' : 'waiting', amount: outcome.pending, people };
}

/** How many expenses a deposit repays (the "copre N spese" note), 0 for ordinary income. */
export function expensesCovered(paymentId: string, reimbursements: Reimbursements) {
  const shares = new Map(reimbursements.shares.map(share => [share.id, share.expense_id]));
  const expenses = new Set<string>();
  for (const receipt of reimbursements.receipts) {
    const expense = receipt.payment_id === paymentId ? shares.get(receipt.share_id) : undefined;
    if (expense) expenses.add(expense);
  }
  return expenses.size;
}

export type ExpenseShareRow = { person: Person; promised: number; received: number; remaining: number };

/** Per person: promised, received and still awaited for one expense (detail panel). */
export function expenseShareRows(expenseId: string, reimbursements: Reimbursements): ExpenseShareRow[] {
  const people = new Map(reimbursements.people.map(person => [person.id, person]));
  const rows = new Map<string, ExpenseShareRow>();
  for (const share of shareProgress(reimbursements)) {
    const person = people.get(share.person_id);
    if (share.expense_id !== expenseId || !person) continue;
    const row = rows.get(person.id) ?? { person, promised: 0, received: 0, remaining: 0 };
    row.promised += share.minor_units;
    row.received += share.received;
    row.remaining += share.remaining;
    rows.set(person.id, row);
  }
  return [...rows.values()];
}

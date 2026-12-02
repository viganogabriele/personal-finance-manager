import type { AccountingDate } from '../../domain/ledger/accounting-date.ts';
import type { Movement } from '../../domain/ledger/ledger.ts';
import type { CurrencyCode } from '../../domain/ledger/money.ts';
import { commitmentsSummary } from './summary.ts';
import type { CommitmentsInput, CurrencyTotals, Loan, OpenShare } from './summary.ts';
import { shareProgress } from '../../domain/ledger/reimbursements.ts';

type Flow = Extract<Movement, { type: 'expense' | 'income' }>;
type Expense = Flow;
type Income = Flow;

export type SettledShare = { id: string; expense: Expense; currency: CurrencyCode; total: number };
/** A deposit that closed shares of this person: when, where and how much of it went to them. */
export type PersonReceipt = { payment: Income; amount: number; shares: number };
export type PersonPage = {
  /** What the person owes you: open reimbursement shares plus loans made to them, per currency. */
  owing: CurrencyTotals;
  /** Open shares, newest expense first (the way they are listed). */
  open: OpenShare[];
  settled: SettledShare[];
  receipts: PersonReceipt[];
  loans: Loan[];
};

/** Everything the person page shows. Nothing is stored: it is all read from the shares, receipts and loans. */
export function personPage(data: CommitmentsInput, personId: string, today: AccountingDate): PersonPage {
  const summary = commitmentsSummary(data, today);
  const open = summary.receivable.filter(share => share.person.id === personId);
  const loans = summary.lent.filter(loan => loan.person?.id === personId);
  const owing: CurrencyTotals = summary.peopleOwing.find(item => item.person.id === personId)?.totals ?? new Map();

  const movements = new Map(data.entries.map(entry => [entry.movement.id, entry.movement]));
  const progress = shareProgress(data.reimbursements);
  const mine = new Map(progress.filter(share => share.person_id === personId).map(share => [share.id, share]));
  const settled: SettledShare[] = [];
  for (const share of mine.values()) {
    const expense = movements.get(share.expense_id);
    if (share.remaining <= 0 && expense?.type === 'expense') {
      settled.push({ id: share.id, expense, currency: expense.amount.currency, total: share.minor_units });
    }
  }
  settled.sort((a, b) => b.expense.date.localeCompare(a.expense.date) || a.id.localeCompare(b.id));

  const byPayment = new Map<string, PersonReceipt>();
  for (const receipt of data.reimbursements.receipts) {
    if (!mine.has(receipt.share_id)) continue;
    const payment = movements.get(receipt.payment_id);
    if (payment?.type !== 'income') continue;
    const row = byPayment.get(payment.id) ?? { payment, amount: 0, shares: 0 };
    row.amount += receipt.minor_units;
    row.shares += 1;
    byPayment.set(payment.id, row);
  }
  const receipts = [...byPayment.values()].sort((a, b) => b.payment.date.localeCompare(a.payment.date) || a.payment.id.localeCompare(b.payment.id));
  return { owing, open, settled, receipts, loans };
}

export type ReceiveShare = { id: string; date: string; remaining: number };

/**
 * Splits a received amount over the open shares, oldest expense first. `selected` limits the shares (null = all of
 * them, the automatic proposal); `edits` pins an amount on a share, which is clipped to what that share still
 * needs and to what is left. Returns the amount given to each share and what no share could take.
 */
export function allocateReceipt(
  total: number, shares: readonly ReceiveShare[], selected: ReadonlySet<string> | null, edits: ReadonlyMap<string, number> = new Map(),
) {
  const ordered = [...shares].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const portions = new Map<string, number>();
  let left = Math.max(0, total);
  for (const share of ordered) {
    const pinned = edits.get(share.id);
    if (pinned === undefined || (selected && !selected.has(share.id))) continue;
    const units = Math.min(Math.max(0, pinned), share.remaining, left);
    if (units > 0) portions.set(share.id, units);
    left -= units;
  }
  for (const share of ordered) {
    if (left <= 0) break;
    if (edits.has(share.id) || (selected && !selected.has(share.id))) continue;
    const units = Math.min(share.remaining, left);
    portions.set(share.id, units);
    left -= units;
  }
  return { portions, unassigned: left };
}

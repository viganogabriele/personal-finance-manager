import type { Movement } from './ledger.ts';
import { moneyFromMinorUnits } from './money.ts';
import type { CurrencyCode } from './money.ts';

export type ReimbursementTreatment = 'shared' | 'personal';
export type Person = { id: string; name: string; preferred_treatment: ReimbursementTreatment; color?: string | null };
export type ReimbursementShare = {
  id: string; expense_id: string; person_id: string; minor_units: number; treatment: ReimbursementTreatment;
};
export type ReimbursementAllocation = { payment_id: string; share_id: string; minor_units: number };
export type Reimbursements = { people: Person[]; shares: ReimbursementShare[]; receipts: ReimbursementAllocation[] };

function addTo(totals: Map<string, bigint>, id: string, units: number) {
  totals.set(id, (totals.get(id) ?? 0n) + BigInt(units));
}

export function parseReimbursementTreatment(value: unknown): ReimbursementTreatment {
  if (value !== 'shared' && value !== 'personal') throw new Error('Invalid reimbursement treatment');
  return value;
}

function totalsFor(reimbursements: Reimbursements) {
  const promised = new Map<string, bigint>();
  const paid = new Map<string, bigint>();
  const payments = new Map<string, bigint>();
  for (const share of reimbursements.shares) {
    addTo(promised, share.expense_id, share.minor_units);
  }
  for (const receipt of reimbursements.receipts) {
    addTo(paid, receipt.share_id, receipt.minor_units);
    addTo(payments, receipt.payment_id, receipt.minor_units);
  }
  return { promised, paid, payments };
}

function assertAmount(units: number) {
  if (!Number.isSafeInteger(units) || units <= 0) throw new Error('Reimbursement amounts must be positive safe integers');
}

export function assertReimbursements(movements: readonly Movement[], data: Reimbursements) {
  const movementById = new Map(movements.map(movement => [movement.id, movement]));
  const people = new Set(data.people.map(person => person.id));
  const shares = new Map(data.shares.map(share => [share.id, share]));
  const { promised, paid, payments } = totalsFor(data);
  for (const share of data.shares) {
    assertAmount(share.minor_units);
    const expense = movementById.get(share.expense_id);
    if (!people.has(share.person_id) || expense?.type !== 'expense' ||
        (promised.get(expense.id) ?? 0n) > BigInt(expense.amount.minorUnits)) {
      throw new Error('Reimbursement shares exceed or do not match the expense');
    }
  }

  const payers = new Map<string, string>();
  for (const receipt of data.receipts) {
    assertAmount(receipt.minor_units);
    const payment = movementById.get(receipt.payment_id);
    const share = shares.get(receipt.share_id);
    const expense = share && movementById.get(share.expense_id);
    if (!share || expense?.type !== 'expense' || payment?.type !== 'income' ||
        payment.amount.currency !== expense.amount.currency ||
        (payments.get(payment.id) ?? 0n) > BigInt(payment.amount.minorUnits) ||
        (paid.get(share.id) ?? 0n) > BigInt(share.minor_units)) {
      throw new Error('Payment exceeds the deposit or remaining share, or uses a different currency');
    }
    const existing = payers.get(payment.id);
    if (existing && existing !== share.person_id) throw new Error('A deposit belongs to a single payer');
    payers.set(payment.id, share.person_id);
  }
}

export function shareProgress(data: Reimbursements) {
  const { paid } = totalsFor(data);
  return data.shares.map(share => {
    const received = Number(paid.get(share.id) ?? 0n);
    return { ...share, received, remaining: share.minor_units - received };
  });
}

/** One expense seen from the owner's pocket. All amounts are minor units in the expense's own currency. */
export type ExpenseOutcome = {
  expenseId: string;
  /** Hai pagato: the full amount that left the account. */
  paid: bigint;
  /** Restituiti: part of the promised shares already covered by received deposits. */
  returned: bigint;
  /** In attesa: promised shares not yet received. */
  pending: bigint;
  /** Di tasca tua: paid minus every promised share, received or not. */
  own: bigint;
};

/**
 * Per expense: what was paid, what came back, what is still awaited and what the owner really spent.
 * A share counts the same whatever its legacy `treatment` says, and a promised share that has not arrived is
 * reported as pending, never as returned. Dated reports attribute everything to the expense's date, so a deposit
 * that lands in another month (or on another account) still belongs to the month of the expense it repays.
 */
export function expenseOutcomes(movements: readonly Movement[], data: Reimbursements): Map<string, ExpenseOutcome> {
  const { promised, paid } = totalsFor(data);
  const received = new Map<string, bigint>();
  for (const share of data.shares) addTo(received, share.expense_id, Number(paid.get(share.id) ?? 0n));
  const outcomes = new Map<string, ExpenseOutcome>();
  for (const movement of movements) {
    if (movement.type !== 'expense') continue;
    const amount = BigInt(movement.amount.minorUnits);
    const owed = min(promised.get(movement.id) ?? 0n, amount);
    const returned = min(received.get(movement.id) ?? 0n, owed);
    outcomes.set(movement.id, { expenseId: movement.id, paid: amount, returned, pending: owed - returned, own: amount - owed });
  }
  return outcomes;
}

function min(a: bigint, b: bigint) {
  return a < b ? a : b;
}

export type RefundPeriod = { from: string; to: string };
export type RefundTotals = { currency: CurrencyCode; paid: bigint; own: bigint; returned: bigint; pending: bigint; count: number };

function emptyTotals(currency: CurrencyCode): RefundTotals {
  return { currency, paid: 0n, own: 0n, returned: 0n, pending: 0n, count: 0 };
}

function addOutcome(totals: RefundTotals, outcome: ExpenseOutcome) {
  totals.paid += outcome.paid;
  totals.own += outcome.own;
  totals.returned += outcome.returned;
  totals.pending += outcome.pending;
  totals.count += 1;
}

function inRange(date: string, period: RefundPeriod | null) {
  return !period || (date >= period.from && date <= period.to);
}

/** Hai pagato / Di tasca tua / Restituiti / In attesa for the expenses of one currency in a period. */
export function refundTotals(movements: readonly Movement[], data: Reimbursements, period: RefundPeriod | null, currency: CurrencyCode): RefundTotals {
  const outcomes = expenseOutcomes(movements, data);
  const totals = emptyTotals(currency);
  for (const movement of movements) {
    const outcome = outcomes.get(movement.id);
    if (outcome && movement.type === 'expense' && movement.amount.currency === currency && inRange(movement.date, period)) addOutcome(totals, outcome);
  }
  return totals;
}

export type CategoryRefundTotals = RefundTotals & { categoryId: string | null };

/** The same four numbers per expense category, largest "Hai pagato" first. */
export function refundTotalsByCategory(movements: readonly Movement[], data: Reimbursements, period: RefundPeriod | null, currency: CurrencyCode): CategoryRefundTotals[] {
  const outcomes = expenseOutcomes(movements, data);
  const rows = new Map<string | null, CategoryRefundTotals>();
  for (const movement of movements) {
    const outcome = outcomes.get(movement.id);
    if (!outcome || movement.type !== 'expense' || movement.amount.currency !== currency || !inRange(movement.date, period)) continue;
    const key = movement.categoryId ?? null;
    const row = rows.get(key) ?? { ...emptyTotals(currency), categoryId: key };
    addOutcome(row, outcome);
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => (a.paid === b.paid ? 0 : a.paid > b.paid ? -1 : 1));
}

/** Expenses at their "di tasca tua" amount, for the months ending with `lastMonth` (inclusive). */
export function refundHistory(movements: readonly Movement[], data: Reimbursements, lastMonth: string, count: number, currency: CurrencyCode) {
  const months: string[] = [];
  const date = new Date(`${lastMonth}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() - (count - 1));
  for (let i = 0; i < count; i++) {
    months.push(date.toISOString().slice(0, 7));
    date.setUTCMonth(date.getUTCMonth() + 1);
  }
  const outcomes = expenseOutcomes(movements, data);
  const buckets = new Map(months.map(month => [month, { month, ...emptyTotals(currency) }]));
  for (const movement of movements) {
    const outcome = outcomes.get(movement.id);
    const bucket = outcome && movement.type === 'expense' && movement.amount.currency === currency ? buckets.get(movement.date.slice(0, 7)) : undefined;
    if (bucket && outcome) addOutcome(bucket, outcome);
  }
  return months.map(month => buckets.get(month)!);
}

/**
 * Reporting projection: expenses shrink to "di tasca tua"; income shrinks by the part that repays an expense
 * (the rest of a deposit stays income). Recorded movements and balances are never touched.
 */
export function ownShareMovements(movements: readonly Movement[], data: Reimbursements): Movement[] {
  const outcomes = expenseOutcomes(movements, data);
  const { payments } = totalsFor(data);
  return movements.flatMap(movement => {
    if (movement.type !== 'expense' && movement.type !== 'income') return [movement];
    const amount = movement.type === 'expense'
      ? outcomes.get(movement.id)?.own ?? BigInt(movement.amount.minorUnits)
      : BigInt(movement.amount.minorUnits) - (payments.get(movement.id) ?? 0n);
    return amount > 0n ? [{ ...movement, amount: moneyFromMinorUnits(Number(amount), movement.amount.currency) }] : [];
  });
}

/** Income without the deposits that repay expenses (they have their own "Rimborsi" row). */
export function incomeWithoutRefunds(movements: readonly Movement[], data: Reimbursements): Movement[] {
  return ownShareMovements(movements, data).filter(movement => movement.type === 'income');
}

export type OpenShare = ReimbursementShare & { received: number; remaining: number; expenseDate: string };

/** Shares of one person in one currency that still wait for money, the oldest expense first (then by id, so the order is stable). */
export function openSharesOldestFirst(movements: readonly Movement[], data: Reimbursements, personId: string, currency: CurrencyCode): OpenShare[] {
  const expenses = new Map(movements.flatMap(movement => movement.type === 'expense' ? [[movement.id, movement] as const] : []));
  return shareProgress(data).flatMap(share => {
    const expense = expenses.get(share.expense_id);
    return share.person_id === personId && share.remaining > 0 && expense?.amount.currency === currency
      ? [{ ...share, expenseDate: expense.date }] : [];
  }).sort((a, b) => a.expenseDate.localeCompare(b.expenseDate) || a.expense_id.localeCompare(b.expense_id) || a.id.localeCompare(b.id));
}

/**
 * Spreads a received amount over the given shares in order, closing each one before moving to the next.
 * `leftover` is what no share could take: the caller decides what to do with it.
 */
export function allocateRefund(shares: readonly { id: string; remaining: number }[], amountMinor: number): { portions: { shareId: string; minorUnits: number }[]; leftover: number } {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) throw new Error('The amount must be a non-negative safe integer');
  let left = amountMinor;
  const portions: { shareId: string; minorUnits: number }[] = [];
  for (const share of shares) {
    if (left <= 0) break;
    const units = Math.min(left, share.remaining);
    if (units > 0) portions.push({ shareId: share.id, minorUnits: units });
    left -= units;
  }
  return { portions, leftover: left };
}

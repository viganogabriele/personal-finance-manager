import type { Movement } from './ledger.ts';
import { moneyFromMinorUnits } from './money.ts';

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
  const shared = new Map<string, bigint>();
  const paid = new Map<string, bigint>();
  const payments = new Map<string, bigint>();
  for (const share of reimbursements.shares) {
    addTo(promised, share.expense_id, share.minor_units);
    if (share.treatment === 'shared') addTo(shared, share.expense_id, share.minor_units);
  }
  for (const receipt of reimbursements.receipts) {
    addTo(paid, receipt.share_id, receipt.minor_units);
    addTo(payments, receipt.payment_id, receipt.minor_units);
  }
  return { promised, shared, paid, payments };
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

/** Reporting projections keep recorded movements and the gross amount intact. */
export function personalCashFlowMovements(movements: readonly Movement[], data: Reimbursements): Movement[] {
  const { shared, payments } = totalsFor(data);
  return movements.flatMap(movement => {
    if (movement.type !== 'expense' && movement.type !== 'income') return [movement];
    const applied = movement.type === 'expense' ? shared : payments;
    const amount = Number(BigInt(movement.amount.minorUnits) - (applied.get(movement.id) ?? 0n));
    return amount > 0 ? [{ ...movement, amount: moneyFromMinorUnits(amount, movement.amount.currency) }] : [];
  });
}

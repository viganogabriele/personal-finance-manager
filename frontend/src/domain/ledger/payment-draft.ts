import { parseAccountingDate } from './accounting-date.ts';
import type { AccountingDate } from './accounting-date.ts';
import type { Movement } from './ledger.ts';
import { shiftDay } from '../../ui/format.ts';
import { moneyFromMinorUnits } from './money.ts';
import type { Money } from './money.ts';

export type DraftDetails = {
  date: AccountingDate | null;
  amount: Money | null;
  accountId: string | null;
  merchant: string;
  cardAlias?: string;
  reportedAmount?: string;
  reportedCurrency?: string;
  /** P3-02: when the Wallet automation ran (ISO 8601), to tell a payment delivered twice from two equal purchases. */
  reportedAt?: string;
  category: string;
  note: string;
  tag?: string;
};

export type DraftCapture = {
  source: 'manual' | 'wallet' | 'receipt';
  externalId: string;
  details: DraftDetails;
};

export type PaymentDraft = DraftCapture & {
  id: string;
  original: DraftDetails;
  createdAt: string;
  status: 'pending' | 'confirmed' | 'matched' | 'discarded';
  movementId: string | null;
};

export function validateDraft(details: DraftDetails) {
  if (details.date !== null) parseAccountingDate(details.date);
  if (details.amount !== null && moneyFromMinorUnits(details.amount.minorUnits, details.amount.currency).minorUnits <= 0) {
    throw new Error('A draft amount must be positive');
  }
}

export function matchesExpense(details: DraftDetails, movement: Movement, dateTolerance = 0) {
  return movement.type === 'expense' && details.amount !== null
    && details.amount.currency === movement.amount.currency
    && details.amount.minorUnits === movement.amount.minorUnits
    && (details.accountId === null || details.accountId === movement.accountId)
    && (details.date === null || details.date === movement.date || (dateTolerance > 0
      && movement.date >= shiftDay(details.date, -dateTolerance) && movement.date <= shiftDay(details.date, dateTolerance)));
}

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { moneyFromMinorUnits } from '@/domain/ledger/money';
import type { PaymentDraft } from '@/domain/ledger/payment-draft';
import type { LedgerArchive } from '@/features/local-ledger/archive';
import type { DraftConfirmation } from '@/features/local-ledger/draft-card';
import { today } from '@/features/local-ledger/presentation';
import { releasePhoto } from '@/features/receipts/photo';

/**
 * Confirms a draft from its quick card: the expense is recorded with the chosen account and category (today when the
 * draft has no date), then the refund share if one was asked. Returns whether the refund could not be saved.
 */
export async function confirmDraftCard(store: LedgerArchive, draft: PaymentDraft, choice: DraftConfirmation) {
  const details = { ...draft.details, accountId: choice.accountId, category: choice.category, date: draft.details.date ?? parseAccountingDate(today()) };
  const movementId = await store.resolveDraft(draft.id, details, undefined, choice.categoryId);
  if (!choice.refund || !details.amount) return { refundFailed: false };
  try {
    await store.saveReimbursementShare(movementId, choice.refund.personId, moneyFromMinorUnits(choice.refund.minorUnits, details.amount.currency));
    return { refundFailed: false };
  } catch {
    return { refundFailed: true };
  }
}

/** Discards a draft and frees its receipt photo. */
export async function discardDraft(store: LedgerArchive, id: string) {
  const photo = await store.receiptPhoto('draft', id);
  await store.discardDraft(id);
  if (photo) releasePhoto(photo);
}

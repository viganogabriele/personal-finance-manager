import { parseAccountingDate } from '../../domain/ledger/accounting-date.ts';
import { parseReportedAmount } from '../../domain/ledger/wallet.ts';
import type { DraftCapture } from '../../domain/ledger/payment-draft.ts';

export const walletDraftIntent = 'quadra.wallet-draft';
export const walletDraftsUpdated = 'quadra:wallet-drafts';

type Invocation = { id: string; name: string; params: Record<string, unknown> };

function readText(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function detailsFrom(params: Record<string, unknown>): DraftCapture['details'] {
  let date: DraftCapture['details']['date'] = null;
  let amount: DraftCapture['details']['amount'] = null;
  const reportedAmount = readText(params.amount);
  const reportedCurrency = readText(params.currency);
  try {
    date = parseAccountingDate(readText(params.date));
  } catch {
    // Leave an unavailable or unsupported date for review.
  }
  // As Shortcuts shows it ("€18,40", "18,40 €", "EUR 18.40"); unclear amounts stay as text for review.
  amount = parseReportedAmount(reportedAmount, reportedCurrency);
  const cardAlias = readText(params.cardAlias);
  const receivedAt = readText(params.receivedAt);
  return {
    date, amount, accountId: null, merchant: readText(params.merchant), category: '', note: '',
    ...(cardAlias ? { cardAlias } : {}),
    ...(receivedAt && Number.isFinite(Date.parse(receivedAt)) ? { reportedAt: new Date(receivedAt).toISOString() } : {}),
    ...(!amount && reportedAmount ? { reportedAmount } : {}),
    ...(!amount && reportedCurrency ? { reportedCurrency } : {}),
  };
}

export async function receiveWalletDrafts(
  invocations: readonly Invocation[],
  captureDraft: (draft: DraftCapture) => Promise<unknown>,
  acknowledge: (invocationId: string) => Promise<unknown>,
) {
  let received = 0;
  let pending = 0;
  for (const invocation of invocations) {
    if (invocation.name !== walletDraftIntent) continue;
    try {
      const transactionId = readText(invocation.params.transactionId);
      await captureDraft({
        externalId: transactionId ? `transaction:${transactionId}` : `invocation:${invocation.id}`,
        source: 'wallet',
        details: detailsFrom(invocation.params),
      });
      received++;
      await acknowledge(invocation.id);
    } catch {
      // The unacknowledged invocation stays available for another delivery.
      pending++;
    }
  }
  return { received, pending };
}

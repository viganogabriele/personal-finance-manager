import { parseAccountingDate } from '../../domain/ledger/accounting-date.ts';
import type { DraftCapture, DraftDetails } from '../../domain/ledger/payment-draft.ts';
import { parseReportedAmount } from '../../domain/ledger/wallet.ts';

const longestPhrase = 240;
/** The link comes from outside: no field of it needs to be longer than this. */
const longestField = 200;

/** Text shared by another app, as one line for the sentence field of the add card; undefined when there is nothing. */
export function normalizeSharedText(text: string): string | undefined {
  return text.replace(/\s+/g, ' ').trim().slice(0, longestPhrase).trimEnd() || undefined;
}

/** A payment reported by a link, saved like the Apple Pay ones: in "Da rivedere", without touching the balances. */
export type WalletDraftInput = DraftCapture & { source: 'wallet' };

/**
 * `quadra://draft?merchant=…&amount=…&currency=…&card=…&date=…&txId=…`, for Android automations. Read like a Wallet
 * payment (see wallet-intake.ts): an unclear amount stays as text and an unusable date stays empty, to be completed
 * while reviewing. Undefined when the link says neither where nor how much. With `txId` the same link is one draft
 * however often it is opened; without it, `now` lets the archive recognise the same payment delivered twice.
 */
export function parseDraftParams(params: Record<string, string | string[] | undefined>, now = new Date()): WalletDraftInput | undefined {
  const read = (name: string) => {
    const value = params[name];
    return ((Array.isArray(value) ? value[0] : value) ?? '').trim().slice(0, longestField);
  };
  const merchant = read('merchant');
  const reportedAmount = read('amount');
  if (!merchant && !reportedAmount) return undefined;
  const reportedCurrency = read('currency');
  const amount = parseReportedAmount(reportedAmount, reportedCurrency);
  const cardAlias = read('card');
  const txId = read('txId');
  let date: DraftDetails['date'] = null;
  try {
    date = parseAccountingDate(read('date'));
  } catch {
    // Left for review.
  }
  return {
    source: 'wallet',
    externalId: txId ? `transaction:${txId}` : `invocation:link-${now.getTime()}-${Math.random().toString(36).slice(2, 10)}`,
    details: {
      date, amount, accountId: null, merchant, category: '', note: '', reportedAt: now.toISOString(),
      ...(cardAlias ? { cardAlias } : {}),
      ...(!amount && reportedAmount ? { reportedAmount } : {}),
      ...(!amount && reportedCurrency ? { reportedCurrency } : {}),
    },
  };
}

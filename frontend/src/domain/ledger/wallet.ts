import { normalizeAmountInput } from '../../ui/format.ts';
import { merchantKey } from './merchant-rule.ts';
import { currencyDecimals, parseMoney } from './money.ts';
import type { CurrencyCode, Money } from './money.ts';
import type { DraftDetails, PaymentDraft } from './payment-draft.ts';

/**
 * P3-02 · Apple Pay → "Da rivedere". The iOS Shortcuts automation "Transazione" passes what Wallet knows: shop, amount
 * (as the phone shows it, "€18,40"), card name and day. Here the amount is read, the card is linked to a Quadra account
 * and a payment that arrives twice is recognised.
 */

const symbols: Record<string, CurrencyCode> = { '€': 'EUR', '$': 'USD', '£': 'GBP', '¥': 'JPY', 'CHF': 'CHF', 'Fr.': 'CHF' };

/**
 * "€18,40", "18,40 €", "EUR 18.40", "$1,234.56", "1.234,56" with currency "EUR": the money, or null when unclear. A
 * negative amount (a refund) and a currency in the text that differs from the one given stay for review.
 */
export function parseReportedAmount(text: string, currencyHint: string): Money | null {
  let value = text.replace(/[\u00a0\u202f]/g, ' ').trim();
  const hint = currencyHint.trim().toUpperCase();
  let written = '';
  for (const [symbol, code] of Object.entries(symbols)) {
    if (value.includes(symbol)) {
      written ||= code;
      value = value.replace(symbol, '');
    }
  }
  const code = /\b([A-Z]{3})\b/.exec(value.toUpperCase())?.[1];
  if (code && Object.hasOwn(currencyDecimals, code)) {
    written ||= code;
    value = value.replace(new RegExp(code, 'i'), '');
  }
  value = value.replace(/\s+/g, '');
  if (/^[-−]/.test(value) || (written && hint && written !== hint)) return null;
  const currency = written || hint;
  if (!currency || !Object.hasOwn(currencyDecimals, currency) || !/^\d[\d.,]*$/.test(value)) return null;
  for (const language of ['en', 'it'] as const) {
    try {
      const money = parseMoney(normalizeAmountInput(value, language, currency as CurrencyCode), currency as CurrencyCode);
      if (money.minorUnits > 0) return money;
    } catch {
      // Try the other reading ("18,40" is Italian, "1,234.56" English).
    }
  }
  return null;
}

/** The name of a Wallet card as a key: "Carta Oro ••1234" and "carta oro 1234" are the same card. */
export const cardKey = (alias: string) => merchantKey(alias);

/** Wallet cards linked to Quadra accounts, stored as a preference: card key → account id. */
export function parseWalletCards(value: string | undefined): Record<string, string> {
  if (!value) return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([key, id]) => key && typeof id === 'string' && id));
  } catch {
    return {};
  }
}

export function validWalletCards(value: string) {
  const parsed = JSON.parse(value) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || value.length > 4000) return false;
  const entries = Object.entries(parsed);
  return entries.length <= 40 && entries.every(([key, id]) => key === cardKey(key) && key.length > 0 && key.length <= 60
    && typeof id === 'string' && id.length > 0 && id.length <= 160);
}

/**
 * Minutes within which the same shop, amount, card and day are the same payment delivered twice (Shortcuts runs an
 * automation again within seconds); two real identical purchases are minutes apart.
 */
export const duplicateWindowMinutes = 2;

/**
 * Whether a payment just reported is one already received: same shop, amount, currency, card and day, and the
 * automation ran within a couple of minutes (Shortcuts sometimes runs it twice). The time is the payment's own
 * (`reportedAt`): payments queued while Quadra was closed arrive together, and the outbound and return metro ticket
 * stay two. Without that time nothing is merged. A discarded twin counts too, so a duplicate does not come back.
 */
export function isDuplicatePayment(details: DraftDetails, drafts: readonly Pick<PaymentDraft, 'source' | 'original'>[]) {
  const at = Date.parse(details.reportedAt ?? '');
  if (!Number.isFinite(at)) return false;
  const same = (other: DraftDetails) => merchantKey(other.merchant) === merchantKey(details.merchant)
    && cardKey(other.cardAlias ?? '') === cardKey(details.cardAlias ?? '') && other.date === details.date
    && Math.abs(Date.parse(other.reportedAt ?? '') - at) <= duplicateWindowMinutes * 60_000
    && (other.amount === null ? details.amount === null && other.reportedAmount === details.reportedAmount
      : details.amount !== null && other.amount.currency === details.amount.currency && other.amount.minorUnits === details.amount.minorUnits);
  // What Wallet sent (`original`), not what the person changed while reviewing.
  return drafts.some(draft => draft.source === 'wallet' && same(draft.original));
}

import { defaultReimbursementMinor } from '../../domain/ledger/preferences.ts';
import type { ReimbursementShareChoice } from '../../domain/ledger/preferences.ts';
import { normalizeAmountInput } from '../../ui/format.ts';
import type { CurrencyCode } from '../../domain/ledger/money.ts';
import { parseMoney } from '../../domain/ledger/money.ts';

export type RefundMode = 'all' | 'half' | 'amount';
/** One person who reimburses part of the expense being entered; `amount` is what the person typed (only for mode `amount`). */
export type RefundEntry = { personId: string; mode: RefundMode; amount: string };

const modeFromChoice: Record<ReimbursementShareChoice, RefundMode> = { all: 'all', half: 'half', none: 'all' };

/** The entry applied by one tap on the chip: the saved person and share. "Nessuna" still reimburses everything, since the tap is the intent. */
export function defaultRefundEntry(personId: string, choice: ReimbursementShareChoice | undefined): RefundEntry {
  return { personId, mode: choice ? modeFromChoice[choice] : 'all', amount: '' };
}

function typedMinor(text: string, language: 'it' | 'en', currency: CurrencyCode) {
  try {
    return parseMoney(normalizeAmountInput(text, language, currency), currency).minorUnits;
  } catch {
    return 0;
  }
}

/**
 * Minor units each entry reimburses, in order. Every share is clamped to what is left of the expense,
 * so the total never exceeds it: "Tutto" takes the remainder, so later people get what is left.
 */
export function resolveRefundShares(
  total: number, entries: readonly RefundEntry[], language: 'it' | 'en', currency: CurrencyCode,
): number[] {
  let remaining = Math.max(0, total);
  return entries.map(entry => {
    const wanted = entry.mode === 'all' ? remaining
      : entry.mode === 'half' ? defaultReimbursementMinor(total, 'half')
      : typedMinor(entry.amount, language, currency);
    const share = Math.max(0, Math.min(wanted, remaining));
    remaining -= share;
    return share;
  });
}

/** Hai pagato / Ti restituiscono / Di tasca tua for the summary. */
export function refundSummary(total: number, shares: readonly number[]) {
  const returned = shares.reduce((sum, share) => sum + share, 0);
  return { paid: total, returned, own: total - returned };
}

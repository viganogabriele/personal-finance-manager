import type { LedgerAccount } from '@/domain/ledger/ledger';
import type { CurrencyCode, Money } from '@/domain/ledger/money';
import { parseReferenceQuote, referenceTotal, withManualQuote } from '@/domain/ledger/planning';
import { accountAppearance } from '@/features/insights/rows';
import type { LedgerSnapshot } from '@/features/local-ledger/use-local-snapshot';


export type AccountKind = 'bank' | 'card' | 'cash' | 'savings' | 'investment';

/** Order and names of the account groups on Conti. */
export const kindGroups: { kind: AccountKind; title: string }[] = [
  { kind: 'bank', title: 'Conti correnti' },
  { kind: 'card', title: 'Carte' },
  { kind: 'cash', title: 'Contanti' },
  { kind: 'savings', title: 'Risparmi' },
  { kind: 'investment', title: 'Investimenti' },
];
export const kindLabels: Record<AccountKind, string> = {
  bank: 'Conto', card: 'Carta', cash: 'Contanti', savings: 'Risparmi', investment: 'Investimenti',
};

/** The account's type: the one saved in the account or, for accounts imported from 1Money, the one its icon suggests. */
export function accountKind(account: LedgerAccount): AccountKind {
  if (account.kind) return account.kind;
  const icon = accountAppearance(account).icon;
  return icon === 'money' ? 'cash' : icon === 'savings' ? 'savings' : icon === 'balance' ? 'card' : 'bank';
}

export { netWorth } from './net-worth';

/** Converted value of one account's balance in `currency`, or undefined without a rate. */
export function convertedBalance(snapshot: LedgerSnapshot, account: LedgerAccount, currency: CurrencyCode): Money | undefined {
  if (account.currency === currency) return undefined;
  const balance = snapshot.balances.get(account.id)?.minorUnits ?? 0;
  const manual = snapshot.manualRates.find(rate => rate.account_id === account.id);
  const quotes = withManualQuote(snapshot.quotes, manual && parseReferenceQuote(manual.date, manual.currency, manual.units_per_eur, 'manual'));
  const value = referenceTotal([{ currency: account.currency, minorUnits: balance }], quotes, currency);
  return value ? { currency, minorUnits: Number(value.minorUnits) } : undefined;
}

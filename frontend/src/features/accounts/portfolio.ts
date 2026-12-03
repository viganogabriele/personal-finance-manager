import { basisPoints, investmentSummary } from '../../domain/ledger/investments.ts';
import type { AccountValuation, InvestmentSummary } from '../../domain/ledger/investments.ts';
import type { AccountRef, LedgerAccount, Movement } from '../../domain/ledger/ledger.ts';

/**
 * Sums of the investment accounts, converted into one currency: what was paid in, the value today (gross, before tax) and the
 * gain. `convert` returns null when a currency has no rate: that account is left out and listed in `missing`.
 */
export function portfolioFigures(input: {
  accounts: readonly LedgerAccount[];
  valuations: readonly AccountValuation[];
  movements: readonly Movement[];
  accountRefs: ReadonlyMap<string, AccountRef>;
  asOf: string;
  convert: (account: LedgerAccount, minorUnits: number) => number | null;
}) {
  const perAccount = new Map<string, InvestmentSummary>();
  const missing: LedgerAccount[] = [];
  let paid = 0;
  let value = 0;
  for (const account of input.accounts) {
    const summary = investmentSummary({ account, valuations: input.valuations, movements: input.movements, accounts: input.accountRefs, asOf: input.asOf });
    perAccount.set(account.id, summary);
    const convertedPaid = input.convert(account, summary.paid);
    const convertedValue = input.convert(account, summary.value);
    if (convertedPaid === null || convertedValue === null) { missing.push(account); continue; }
    paid += convertedPaid;
    value += convertedValue;
  }
  const gain = value - paid;
  return { paid, value, gain, basisPoints: basisPoints(gain, paid), perAccount, missing };
}

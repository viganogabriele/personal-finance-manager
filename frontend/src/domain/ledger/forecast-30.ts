import { parseAccountingDate } from './accounting-date.ts';
import type { AccountingDate } from './accounting-date.ts';
import { calendarOccurrences, dayOffset, futureLedgerChanges, projectBalance } from './forecast.ts';
import type { OccurrenceException, Recurrence } from './forecast.ts';
import { isInvestmentAccount } from './investments.ts';
import { calculateBalances } from './ledger.ts';
import type { LedgerAccount, Movement } from './ledger.ts';
import type { CurrencyCode } from './money.ts';
import { referenceTotal, totalsByCurrency } from './planning.ts';
import type { ReferenceQuote } from './planning.ts';

export type ForecastScenario = { accountId: string; date: AccountingDate; kind: 'expense' | 'income'; amountMinor: number };

/** Registered movements through `from` are in the opening balance; pending occurrences on `from` are projected. */
export function forecast30Days(input: {
  from: AccountingDate; accounts: readonly LedgerAccount[]; movements: readonly Movement[];
  recurrences: readonly Recurrence[]; exceptions: readonly OccurrenceException[];
  quotes?: readonly ReferenceQuote[]; referenceCurrency?: CurrencyCode; scenario?: ForecastScenario;
}) {
  const from = parseAccountingDate(input.from);
  const through = dayOffset(from, 29);
  const accountRefs = new Map(input.accounts.map(account => [account.id, account]));
  const opening = calculateBalances(input.accounts, input.movements.filter(movement => movement.date <= from));
  const occurrences = calendarOccurrences(input.recurrences, input.exceptions, from, through);
  const scenario = input.scenario;
  if (scenario) {
    parseAccountingDate(scenario.date);
    if (!accountRefs.has(scenario.accountId) || scenario.date < from || scenario.date > through ||
        (scenario.kind !== 'expense' && scenario.kind !== 'income') ||
        !Number.isSafeInteger(scenario.amountMinor) || scenario.amountMinor <= 0) throw new Error('Invalid forecast scenario');
  }
  function calculate(withScenario: boolean) {
    const balances = new Map(input.accounts.map(account => {
      const registered = futureLedgerChanges(accountRefs, account.id, input.movements, from);
      if (withScenario && scenario?.accountId === account.id) {
        registered.push({ id: 'scenario', date: scenario.date, label: 'Scenario',
          delta: scenario.kind === 'expense' ? -scenario.amountMinor : scenario.amountMinor,
          estimated: true, registered: false });
      }
      const initial = opening.get(account.id)!;
      const projection = projectBalance(account.id, initial, occurrences, from, through, undefined, registered);
      return [account.id, projection.days.at(-1)?.closing ?? initial] as const;
    }));
    // Accounts left out of the total and investment accounts are not liquidity: they stay out of the forecast total (their own balance is still projected).
    const totals = totalsByCurrency(input.accounts.filter(account => !isInvestmentAccount(account) && account.includeInTotal !== 0), balances);
    return { balances, totals, referenceTotal: referenceTotal(totals, input.quotes, input.referenceCurrency) };
  }
  return { from, through, base: calculate(false), scenario: scenario ? calculate(true) : null };
}

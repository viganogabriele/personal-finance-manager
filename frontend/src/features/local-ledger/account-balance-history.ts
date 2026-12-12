import { getMovementPostings } from '../../domain/ledger/ledger.ts';
import { shiftDay } from '../../ui/format.ts';

import type { LedgerSnapshot } from './use-local-snapshot';

type BalancePoint = { date: string; value: number };

/** Closing balances in chronological order, including days with no movements. */
export function accountBalanceHistory(
  snapshot: Pick<LedgerSnapshot, 'accounts' | 'balances'>,
  entries: LedgerSnapshot['entries'],
  accountIds: readonly string[],
  end: string,
  days: number,
): Map<string, BalancePoint[]> {
  const accounts = new Map(snapshot.accounts.map(account => [account.id, account]));
  const dates = Array.from({ length: days }, (_, offset) => shiftDay(end, -offset));
  const start = dates[dates.length - 1];
  const changes = new Map(accountIds.map(id => [id, {
    closing: snapshot.balances.get(id)?.minorUnits ?? 0,
    daily: new Map<string, number>(),
  }]));

  for (const { movement } of entries) {
    if (movement.date <= start) continue;
    for (const posting of getMovementPostings(movement, accounts)) {
      const change = changes.get(posting.accountId);
      if (!change) continue;
      if (movement.date > end) change.closing -= posting.amount.minorUnits;
      else change.daily.set(movement.date, (change.daily.get(movement.date) ?? 0) + posting.amount.minorUnits);
    }
  }

  const history = new Map<string, BalancePoint[]>();
  for (const [id, { closing, daily }] of changes) {
    let running = closing;
    const points = dates.map(date => {
      const value = running;
      running -= daily.get(date) ?? 0;
      return { date, value };
    });
    history.set(id, points.reverse());
  }
  return history;
}

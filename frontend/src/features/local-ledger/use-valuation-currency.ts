import { useSyncExternalStore } from 'react';

import type { CurrencyCode } from '@/domain/ledger/money';

let preferredCurrency: CurrencyCode = 'EUR';
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function read() {
  return preferredCurrency;
}

function readServer(): CurrencyCode {
  return 'EUR';
}

function select(currency: CurrencyCode) {
  if (currency === preferredCurrency) return;
  preferredCurrency = currency;
  for (const listener of listeners) listener();
}

/** Sets the currency used to total balances (the "Valuta principale" preference) from outside a component. */
export const setValuationCurrency = select;

export function useValuationCurrency() {
  return [useSyncExternalStore(subscribe, read, readServer), select] as const;
}

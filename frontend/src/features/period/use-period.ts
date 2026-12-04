import { useSyncExternalStore } from 'react';

import { today } from '../local-ledger/presentation';

import { thisMonth } from './period';
import type { PeriodSelection } from './period';

/**
 * One period for the whole app, like 1Money: choosing "Settimana" in Categorie keeps it in Movimenti and Analisi.
 * Lives in memory for this session; a new start opens on the current month.
 */
let current: PeriodSelection | undefined;
const listeners = new Set<() => void>();

function read() {
  current ??= thisMonth(today());
  return current;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setSharedPeriod(selection: PeriodSelection) {
  current = selection;
  listeners.forEach(listener => listener());
}

export function useSharedPeriod() {
  const selection = useSyncExternalStore(subscribe, read, read);
  return [selection, setSharedPeriod] as const;
}

import { useSyncExternalStore } from 'react';

/** Whether the Investimenti placeholder is shown (preference "investments_enabled", off by default). */
let enabled = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setInvestmentsEnabled(value: boolean) {
  if (value === enabled) return;
  enabled = value;
  for (const listener of listeners) listener();
}

export function useInvestmentsEnabled() {
  return useSyncExternalStore(subscribe, () => enabled, () => false);
}

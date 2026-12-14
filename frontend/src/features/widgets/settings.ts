import { useSyncExternalStore } from 'react';

import { readStoredWidgetSettings, writeStoredWidgetSettings } from './storage';

/**
 * "Nascondi importi nei widget" (P3-04), a setting of this device. Until the person chooses, it follows the app lock:
 * on when the lock is on.
 */
let hideAmounts: boolean | null = (() => {
  const stored = readStoredWidgetSettings();
  return stored === 'hide' ? true : stored === 'show' ? false : null;
})();
const listeners = new Set<() => void>();

export const getWidgetHideAmounts = () => hideAmounts;
export function setWidgetHideAmounts(value: boolean) {
  hideAmounts = value;
  writeStoredWidgetSettings(value ? 'hide' : 'show');
  for (const listener of listeners) listener();
}
export function subscribeWidgetSettings(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const useWidgetHideAmounts = () => useSyncExternalStore(subscribeWidgetSettings, getWidgetHideAmounts, getWidgetHideAmounts);

export { widgetAmountsHidden } from './data';

import { Storage } from 'expo-sqlite/kv-store';
import { useSyncExternalStore } from 'react';

/** Vibration is a setting of this device, like the theme: not in the backup or the sync. On unless turned off. */
const key = 'quadra-haptics';

let enabled: boolean | undefined;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function hapticsEnabled() {
  if (enabled === undefined) {
    try {
      enabled = Storage.getItemSync(key) !== 'off';
    } catch {
      enabled = true;
    }
  }
  return enabled;
}

export function setHapticsEnabled(value: boolean) {
  enabled = value;
  try {
    Storage.setItemSync(key, value ? 'on' : 'off');
  } catch {
    // The choice still holds until the app is closed.
  }
  listeners.forEach(listener => listener());
}

export function useHapticsEnabled() {
  return useSyncExternalStore(subscribe, hapticsEnabled, hapticsEnabled);
}

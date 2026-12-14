import { alertTypes } from '../insights/weekly.ts';
import type { AlertType } from '../insights/weekly.ts';

/**
 * P7-05 · the alert settings of this device. Every type is on by default for the "La tua settimana" card; notifications
 * on the phone are a separate choice, so the permission is asked only when the person turns them on.
 */
export type AlertSettings = {
  types: Record<AlertType, boolean>;
  notify: boolean;
  /** Monday of the week in which the card was closed: it comes back the week after. */
  dismissedWeek: string | null;
  /** Keys of the alerts already notified from this device, newest last. */
  sent: string[];
};

/** Enough to remember a long time of alerts without growing forever. */
export const maxSentKeys = 400;

export function defaultAlertSettings(): AlertSettings {
  return { types: Object.fromEntries(alertTypes.map(type => [type, true])) as Record<AlertType, boolean>, notify: false, dismissedWeek: null, sent: [] };
}

export function parseAlertSettings(text: string | null): AlertSettings {
  const settings = defaultAlertSettings();
  if (!text) return settings;
  try {
    const value = JSON.parse(text) as Partial<AlertSettings>;
    for (const type of alertTypes) if (typeof value.types?.[type] === 'boolean') settings.types[type] = value.types[type];
    if (typeof value.notify === 'boolean') settings.notify = value.notify;
    if (typeof value.dismissedWeek === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.dismissedWeek)) settings.dismissedWeek = value.dismissedWeek;
    if (Array.isArray(value.sent)) settings.sent = value.sent.filter((item): item is string => typeof item === 'string').slice(-maxSentKeys);
  } catch {
    // A damaged value falls back to the defaults.
  }
  return settings;
}

export function withSent(settings: AlertSettings, keys: readonly string[]): AlertSettings {
  const sent = [...settings.sent.filter(key => !keys.includes(key)), ...keys].slice(-maxSentKeys);
  return { ...settings, sent };
}

export function createAlertSettingsStore(storage: { read: () => string | null; write: (value: string) => void }) {
  let state = parseAlertSettings(storage.read());
  const listeners = new Set<() => void>();
  function update(next: AlertSettings) {
    state = next;
    storage.write(JSON.stringify(next));
    for (const listener of listeners) listener();
  }
  return {
    getAlertSettings: () => state,
    subscribeAlertSettings(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    setAlertType: (type: AlertType, enabled: boolean) => update({ ...state, types: { ...state.types, [type]: enabled } }),
    setAlertNotify: (notify: boolean) => update({ ...state, notify }),
    dismissWeek: (week: string) => update({ ...state, dismissedWeek: week }),
    markAlertsSent: (keys: readonly string[]) => { if (keys.length) update(withSent(state, keys)); },
    /** Replaces the remembered keys (after forgetting the alerts that are no longer true). */
    setSentAlerts: (keys: readonly string[]) => {
      const next = [...new Set(keys)].slice(-maxSentKeys);
      if (next.length !== state.sent.length || next.some((key, index) => key !== state.sent[index])) update({ ...state, sent: next });
    },
  };
}

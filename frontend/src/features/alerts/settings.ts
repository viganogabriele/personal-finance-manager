import { useSyncExternalStore } from 'react';

import { createAlertSettingsStore } from './settings-core';
import { readStoredAlerts, writeStoredAlerts } from './storage';

export type { AlertSettings } from './settings-core';

const store = createAlertSettingsStore({ read: readStoredAlerts, write: writeStoredAlerts });

export const { getAlertSettings, subscribeAlertSettings, setAlertType, setAlertNotify, dismissWeek, markAlertsSent, setSentAlerts } = store;
export const useAlertSettings = () => useSyncExternalStore(subscribeAlertSettings, getAlertSettings, getAlertSettings);

import Constants, { ExecutionEnvironment } from 'expo-constants';

import * as stub from './notifications.fallback';

// Expo Go has no notifications support (see calendar-reminders.native.ts): the alerts stay in the card there and
// notify in a development or release build.
const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

type AlertNotifications = typeof stub;
const device: AlertNotifications = inExpoGo ? stub : require('./notifications-device.native');

export const alertNotificationsAvailable = device.alertNotificationsAvailable;
export const enableAlertNotifications = device.enableAlertNotifications;
export const refreshAlertNotifications = device.refreshAlertNotifications;
export const purgeDetailedNotifications = device.purgeDetailedNotifications;
export const subscribeAlertTaps = device.subscribeAlertTaps;

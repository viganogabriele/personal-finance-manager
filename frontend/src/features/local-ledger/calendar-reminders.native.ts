import Constants, { ExecutionEnvironment } from 'expo-constants';

import * as stub from './calendar-reminders.fallback';

// Expo Go has no notifications support (it only prints warnings), so the module is not even loaded there:
// reminders work in a development or release build.
const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

type Reminders = typeof stub;
const device: Reminders = inExpoGo ? stub : require('./calendar-reminders-device.native');

export const remindersAvailable = device.remindersAvailable;
export const remindersEnabled = device.remindersEnabled;
export const setRemindersEnabled = device.setRemindersEnabled;
export const refreshReminders = device.refreshReminders;

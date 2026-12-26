import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationVisibility, IosAuthorizationStatus } from 'expo-notifications';
import Storage from 'expo-sqlite/kv-store';
import { Platform } from 'react-native';

import { parseAccountingDate } from '../../domain/ledger/accounting-date';
import { calendarOccurrences, dayOffset } from '../../domain/ledger/forecast';
import { translate } from '../../i18n/messages';
import { getLanguage } from '../../i18n/use-language';
import { getArchiveForProfile } from './database';
import { today } from './presentation';

const preference = 'quadra-calendar-reminders';
const prefix = 'quadra-calendar:';
const channelId = 'calendar';
export const remindersAvailable = true;

Notifications.setNotificationHandler({
  handleNotification: async notification => {
    // Every Quadra notification is shown (the alerts of P7-05 set the same handler).
    const show = notification.request.identifier.startsWith('quadra-');
    return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: false, shouldSetBadge: false };
  },
});

export async function remindersEnabled() {
  return (await Storage.getItem(preference)) === 'on';
}

function allowed(permission: Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>) {
  return permission.granted || permission.ios?.status === IosAuthorizationStatus.PROVISIONAL;
}

async function configureChannel(title: string) {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(channelId, {
      name: title, importance: AndroidImportance.DEFAULT,
      lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
    });
  }
}

export async function setRemindersEnabled(enabled: boolean) {
  if (enabled) {
    await configureChannel(translate(getLanguage(), 'Scadenze Quadra'));
    const current = await Notifications.getPermissionsAsync();
    if (!allowed(current) && (!current.canAskAgain || !allowed(await Notifications.requestPermissionsAsync()))) {
      await Storage.removeItem(preference);
      await refreshReminders();
      return false;
    }
  }
  if (enabled) await Storage.setItem(preference, 'on');
  else await Storage.removeItem(preference);
  await refreshReminders();
  return enabled;
}

let queue: Promise<void> = Promise.resolve();
export function refreshReminders() {
  const operation = queue.then(async () => {
    const desired = new Map<string, Date>();
    const enabled = await remindersEnabled();
    const language = getLanguage();
    const title = translate(language, 'Scadenze Quadra');
    const body = translate(language, 'Apri il calendario per vedere le scadenze di oggi.');
    if (enabled && allowed(await Notifications.getPermissionsAsync())) {
      await configureChannel(title);
      const archive = await getArchiveForProfile('personal');
      if (!archive) throw new Error('Archive unavailable');
      const { recurrences, occurrenceExceptions } = await archive.calendar();
      const from = parseAccountingDate(today());
      const now = Date.now();
      const pendingDates = new Set(calendarOccurrences(recurrences, occurrenceExceptions, from, dayOffset(from, 29))
        .filter(item => item.status === 'pending').map(item => item.date));
      for (const date of pendingDates) {
        const when = new Date(`${date}T09:00:00`);
        if (when.getTime() > now) desired.set(prefix + date, when);
      }
    }
    const existing = (await Notifications.getAllScheduledNotificationsAsync()).filter(item => item.identifier.startsWith(prefix));
    for (const item of existing) {
      const when = desired.get(item.identifier);
      if (when && item.content.data?.when === when.getTime() && item.content.data?.href === '/forecast'
        && item.content.title === title && item.content.body === body) {
        desired.delete(item.identifier);
      } else {
        await Notifications.cancelScheduledNotificationAsync(item.identifier);
      }
    }
    for (const [identifier, date] of desired) {
      await Notifications.scheduleNotificationAsync({
        identifier,
        content: { title, body, data: { when: date.getTime(), href: '/forecast' } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date, channelId },
      });
    }
  });
  queue = operation.catch(() => {});
  return operation;
}

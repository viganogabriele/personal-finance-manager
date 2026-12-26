import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationVisibility, IosAuthorizationStatus } from 'expo-notifications';
import { Platform } from 'react-native';

import { parseAccountingDate } from '../../domain/ledger/accounting-date';
import { dayOffset } from '../../domain/ledger/forecast';
import { translate } from '../../i18n/messages';
import { getLanguage } from '../../i18n/use-language';
import { primaryCurrency } from '../insights/summary';
import { keysToKeep, newAlerts, nextSunday, sentKeys, weeklySummary } from '../insights/weekly';
import { getArchiveForProfile } from '../local-ledger/database';
import { today } from '../local-ledger/presentation';
import { notificationsMayShowAmounts } from '../lock/store';
import { getAlertSettings, setAlertNotify, setSentAlerts } from './settings';
import { alertText, weeklyNotificationText } from './text';

const alertPrefix = 'quadra-alert:';
const weeklyPrefix = 'quadra-weekly:';
const channelId = 'alerts';
/** At most this many notifications at once: the rest are in the card. */
const maxAtOnce = 3;
export const alertNotificationsAvailable = true;

Notifications.setNotificationHandler({
  handleNotification: async notification => {
    // Every Quadra notification (calendar reminders and alerts) is shown, also with the app open.
    const show = notification.request.identifier.startsWith('quadra-');
    return { shouldShowBanner: show, shouldShowList: show, shouldPlaySound: false, shouldSetBadge: false };
  },
});

function allowed(permission: Awaited<ReturnType<typeof Notifications.getPermissionsAsync>>) {
  return permission.granted || permission.ios?.status === IosAuthorizationStatus.PROVISIONAL;
}

async function configureChannel() {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(channelId, {
      name: translate(getLanguage(), 'Avvisi Quadra'), importance: AndroidImportance.DEFAULT,
      lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
    });
  }
}

/** Turns the notifications on, asking the permission only now (P7-05). False when the person refuses it. */
export async function enableAlertNotifications() {
  await configureChannel();
  const current = await Notifications.getPermissionsAsync();
  if (!allowed(current) && (!current.canAskAgain || !allowed(await Notifications.requestPermissionsAsync()))) return false;
  setAlertNotify(true);
  await refreshAlertNotifications();
  return true;
}

/** A tap on an alert opens what it talks about (the `href` saved with it). */
let handled: string | undefined;
export function subscribeAlertTaps(open: (href: unknown) => void) {
  const follow = (response: Notifications.NotificationResponse | null) => {
    const { identifier, content } = response?.notification.request ?? {};
    if (!identifier?.startsWith('quadra-') || !content?.data?.href || handled === `${identifier}:${response!.notification.date}`) return;
    handled = `${identifier}:${response!.notification.date}`;
    open(content.data.href);
    Notifications.clearLastNotificationResponse();
  };
  // A tap that opened the app from closed happened before this listener: read it once.
  follow(Notifications.getLastNotificationResponse());
  const subscription = Notifications.addNotificationResponseReceivedListener(follow);
  return () => subscription.remove();
}

let queue: Promise<void> = Promise.resolve();

async function runRefresh() {
  const settings = getAlertSettings();
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const weekly = scheduled.filter(item => item.identifier.startsWith(weeklyPrefix));
  if (!settings.notify || !allowed(await Notifications.getPermissionsAsync())) {
    for (const item of weekly) await Notifications.cancelScheduledNotificationAsync(item.identifier);
    return;
  }
  await configureChannel();
  const archive = await getArchiveForProfile('personal');
  if (!archive) throw new Error('Archive unavailable');
  const snapshot = await archive.snapshot();
  const now = parseAccountingDate(today());
  const input = {
    accounts: snapshot.accounts, movements: snapshot.entries.map(entry => entry.movement), reimbursements: snapshot.reimbursements,
    budgets: snapshot.budgets, recurrences: snapshot.recurrences, occurrenceExceptions: snapshot.occurrenceExceptions, today: now,
    currency: primaryCurrency(snapshot.accounts, snapshot.preferences.primary_currency),
  };
  const language = getLanguage();
  const t = (message: string, ...values: (string | number)[]) => translate(language, message, ...values);
  const names = {
    categoryName: (id: string | null) => (id ? snapshot.categories.find(item => item.id === id)?.name ?? '?' : t('Senza categoria')),
    accountName: (id: string) => snapshot.accounts.find(item => item.id === id)?.name ?? '?',
    personName: (id: string) => snapshot.reimbursements.people.find(item => item.id === id)?.name ?? '?',
  };

  // Keys of alerts no longer true are forgotten; only the alerts actually notified are remembered, so the rest go
  // out at the next refresh.
  const { alerts } = weeklySummary(input);
  const kept = keysToKeep(settings.sent, alerts, now);
  const toSend = newAlerts(alerts, new Set(kept), type => settings.types[type]).slice(0, maxAtOnce);
  for (const alert of toSend) {
    // Re-read the lock state right before every delivery so a lock toggled during snapshot loading is respected.
    const text = alertText(alert, { t, language, amounts: notificationsMayShowAmounts(), ...names });
    await Notifications.scheduleNotificationAsync({
      identifier: alertPrefix + alert.key,
      content: { title: text.title, body: text.body, data: { href: text.href } },
      trigger: Platform.OS === 'android' ? { channelId } : null,
    });
  }
  setSentAlerts([...kept, ...sentKeys(toSend)]);

  // Sunday at 19:00 (next week's when this Sunday's has gone), with the figures known now.
  let sunday = nextSunday(now);
  if (new Date(`${sunday}T19:00:00`).getTime() <= Date.now()) sunday = dayOffset(sunday, 7);
  const when = new Date(`${sunday}T19:00:00`);
  // The figures of the week that ends that Sunday (what is recorded so far), not of the last 7 days before today.
  const summary = weeklySummary({ ...input, today: sunday });
  const text = weeklyNotificationText(summary.spent, summary.average, input.currency, { t, language, amounts: notificationsMayShowAmounts() });
  const identifier = weeklyPrefix + sunday;
  const keep = settings.types.weekly_summary
    ? weekly.find(item => item.identifier === identifier && item.content.body === text.body && item.content.title === text.title) : undefined;
  for (const item of weekly) if (item !== keep) await Notifications.cancelScheduledNotificationAsync(item.identifier);
  if (settings.types.weekly_summary && !keep) {
    await Notifications.scheduleNotificationAsync({
      identifier,
      content: { title: text.title, body: text.body, data: { href: '/' } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: when, channelId },
    });
  }
}

/** Works the alerts out again (after a save and when the app opens): new ones notify once, the Sunday summary is rescheduled. */
export function refreshAlertNotifications() {
  const operation = queue.then(runRefresh);
  queue = operation.catch(() => {});
  return operation;
}

/**
 * Serialized with refreshes: immediately clears delivered and scheduled detailed notifications when the app lock turns
 * on, then immediately reschedules without amounts.
 */
export function purgeDetailedNotifications() {
  const operation = queue.then(async () => {
    await Notifications.dismissAllNotificationsAsync().catch(() => {});
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const item of scheduled) {
      if (item.identifier.startsWith(weeklyPrefix) || item.identifier.startsWith(alertPrefix)) {
        await Notifications.cancelScheduledNotificationAsync(item.identifier);
      }
    }
    await runRefresh();
  });
  queue = operation.catch(() => {});
  return operation;
}

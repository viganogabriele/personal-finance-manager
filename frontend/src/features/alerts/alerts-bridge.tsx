import type { Href } from 'expo-router';
import { useRootNavigationState, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';

import { getArchiveForProfile } from '@/features/local-ledger/database';
import { subscribeLock, useLock } from '@/features/lock/store';
import { useLanguage } from '@/i18n/use-language';

import { alertNotificationsAvailable, refreshAlertNotifications, subscribeAlertTaps } from './notifications';
import { subscribeAlertSettings } from './settings';

/**
 * P7-05 · keeps the phone's alerts up to date: when the app opens or comes back, after every saved change (a little
 * later, so a burst of saves is one refresh) and when a setting changes. A tap on a notification opens its screen.
 */
export default function AlertsBridge() {
  const { language } = useLanguage();
  const router = useRouter();
  const navigationReady = Boolean(useRootNavigationState()?.key);
  const { opened, locked, active: lockOn } = useLock();
  const lockWasOn = useRef(lockOn);
  // Turning the lock on also removes the notifications already delivered: they may show amounts and names.
  useEffect(() => {
    const turnedOn = lockOn && !lockWasOn.current;
    lockWasOn.current = lockOn;
    if (!turnedOn || Platform.OS === 'web' || !alertNotificationsAvailable) return;
    // Loaded only here: the Web and Expo Go have no notifications module.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const notifications = require('expo-notifications') as typeof import('expo-notifications');
    void notifications.dismissAllNotificationsAsync().catch(() => {});
  }, [lockOn]);
  useEffect(() => {
    if (!alertNotificationsAvailable || !navigationReady || !opened || locked) return;
    return subscribeAlertTaps(href => router.push(href as Href));
  }, [navigationReady, opened, locked, router]);

  useEffect(() => {
    if (!alertNotificationsAvailable) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { void refreshAlertNotifications().catch(() => {}); }, 1500);
    };
    refresh();
    const appState = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    const settings = subscribeAlertSettings(refresh);
    // Turning the lock on must take the amounts out of what is already scheduled (the Sunday summary).
    const lock = subscribeLock(refresh);
    let unsubscribeCommits: (() => void) | undefined;
    let active = true;
    void getArchiveForProfile('personal').then(archive => {
      if (active && archive) unsubscribeCommits = archive.onCommit(refresh);
    }).catch(() => {});
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      appState.remove();
      settings();
      lock();
      unsubscribeCommits?.();
    };
  }, [language]);
  return null;
}

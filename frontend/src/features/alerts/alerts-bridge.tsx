import { useEffect, useRef } from 'react';
import type { Href } from 'expo-router';
import { useRootNavigationState, useRouter } from 'expo-router';
import { AppState, Platform } from 'react-native';

import { getArchiveForProfile } from '@/features/local-ledger/database';
import { subscribeLock, useLock } from '@/features/lock/store';
import { useLanguage } from '@/i18n/use-language';

import { alertNotificationsAvailable, purgeDetailedNotifications, refreshAlertNotifications, subscribeAlertTaps } from './notifications';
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
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // Turning the lock on immediately clears delivered and scheduled detailed notifications in the serialized queue.
  useEffect(() => {
    const turnedOn = lockOn && !lockWasOn.current;
    lockWasOn.current = lockOn;
    if (!turnedOn || Platform.OS === 'web' || !alertNotificationsAvailable) return;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = undefined;
    }
    void purgeDetailedNotifications().catch(() => {});
  }, [lockOn]);

  useEffect(() => {
    if (!alertNotificationsAvailable || !navigationReady || !opened || locked) return;
    return subscribeAlertTaps(href => router.push(href as Href));
  }, [navigationReady, opened, locked, router]);

  useEffect(() => {
    if (!alertNotificationsAvailable) return;
    const refresh = () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        timerRef.current = undefined;
        void refreshAlertNotifications().catch(() => {});
      }, 1500);
    };
    refresh();
    const appState = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    const settings = subscribeAlertSettings(refresh);
    const lock = subscribeLock(refresh);
    let unsubscribeCommits: (() => void) | undefined;
    let active = true;
    void getArchiveForProfile('personal').then(archive => {
      if (active && archive) unsubscribeCommits = archive.onCommit(refresh);
    }).catch(() => {});
    return () => {
      active = false;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = undefined;
      }
      appState.remove();
      settings();
      lock();
      unsubscribeCommits?.();
    };
  }, [language]);
  return null;
}

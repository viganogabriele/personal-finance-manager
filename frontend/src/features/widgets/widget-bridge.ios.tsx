import Constants, { ExecutionEnvironment } from 'expo-constants';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { parseAccountingDate } from '@/domain/ledger/accounting-date';
import { getArchiveForProfile } from '@/features/local-ledger/database';
import { today } from '@/features/local-ledger/presentation';
import { getLock, subscribeLock } from '@/features/lock/store';
import { useLanguage } from '@/i18n/use-language';

import { widgetData } from './data';
import { getWidgetHideAmounts, subscribeWidgetSettings, widgetAmountsHidden } from './settings';

const appGroup = 'group.io.github.viganogabriele.quadra';
// Expo Go has no widget extension and no ExtensionStorage module: load it only in the installed app.
const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
type Storage = { set: (key: string, value: string) => void };
const native: { ExtensionStorage: { new (group: string): Storage; reloadWidget: () => void } } | undefined =
  inExpoGo ? undefined : require('@bacons/apple-targets');

/** P3-04 · Writes the widgets' summary at start, when the app comes back, after every save and when a setting changes. */
export default function WidgetBridge() {
  const { t, language } = useLanguage();
  useEffect(() => {
    if (!native) return;
    const storage = new native.ExtensionStorage(appGroup);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    const write = (now = false) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void (async () => {
        const archive = await getArchiveForProfile('personal');
        if (!archive || !active) return;
        const snapshot = await archive.snapshot();
        const data = widgetData({
          accounts: snapshot.accounts, balances: snapshot.balances, movements: snapshot.entries.map(entry => entry.movement),
          reimbursements: snapshot.reimbursements, recurrences: snapshot.recurrences, occurrenceExceptions: snapshot.occurrenceExceptions,
          preferredCurrency: snapshot.preferences.primary_currency, today: parseAccountingDate(today()), language,
          hidden: widgetAmountsHidden(getLock().active, getWidgetHideAmounts()), t,
        });
        storage.set('widget', JSON.stringify(data));
        native.ExtensionStorage.reloadWidget();
      })().catch(() => {}), now ? 0 : 800);
    };
    write();
    // Going to the background writes at once: iOS may suspend the app before a delayed write.
    const appState = AppState.addEventListener('change', state => { if (state === 'active' || state === 'background') write(state === 'background'); });
    const lock = subscribeLock(() => write());
    const settings = subscribeWidgetSettings(() => write());
    let commits: (() => void) | undefined;
    void getArchiveForProfile('personal').then(archive => { if (active && archive) commits = archive.onCommit(() => write()); }).catch(() => {});
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      appState.remove();
      lock();
      settings();
      commits?.();
    };
  }, [language, t]);
  return null;
}

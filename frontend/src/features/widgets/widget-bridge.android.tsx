import { requireOptionalNativeModule } from 'expo';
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

const inExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
const native = inExpoGo ? null : requireOptionalNativeModule<{ setWidgetData: (json: string) => void }>('QuadraAndroidWidgets');

/** P5-03 · Writes the widgets' summary into Android SharedPreferences and updates home-screen widgets. */
export default function WidgetBridge() {
  const { t, language } = useLanguage();
  useEffect(() => {
    if (!native) return;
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
        native.setWidgetData(JSON.stringify(data));
      })().catch(() => {}), now ? 0 : 800);
    };
    write();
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
